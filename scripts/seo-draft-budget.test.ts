import assert from "node:assert/strict";

type Entry = {
  id: string;
  eventName: string;
  timestamp: Date;
  eventData: unknown;
};
const entries: Entry[] = [];
let failTransaction = false;
const analytics = {
  findMany: async () =>
    entries.map(({ timestamp, eventData }) => ({ timestamp, eventData })),
  findUnique: async ({ where }: { where: { id: string } }) =>
    entries.find((entry) => entry.id === where.id) ?? null,
  create: async ({
    data,
  }: {
    data: { eventName: string; eventData: unknown };
  }) => {
    const entry = {
      ...data,
      id: String(entries.length + 1),
      timestamp: new Date(),
    };
    entries.push(entry);
    return { id: entry.id };
  },
  update: async ({
    where,
    data,
  }: {
    where: { id: string };
    data: { eventData: unknown };
  }) => {
    const entry = entries.find((item) => item.id === where.id);
    if (!entry) throw new Error("Missing");
    entry.eventData = data.eventData;
  },
};
const moduleConstructor = require("node:module").Module as new (
  id: string,
) => NodeModule;
const filename = require.resolve("@/lib/prisma");
const mockedModule = new moduleConstructor(filename);
mockedModule.filename = filename;
mockedModule.loaded = true;
mockedModule.exports = {
  prisma: {
    analytics,
    $transaction: async (
      fn: (tx: { analytics: typeof analytics }) => Promise<unknown>,
      options: { isolationLevel: string },
    ) => {
      assert.equal(options.isolationLevel, "Serializable");
      if (failTransaction) throw new Error("Conflict");
      return fn({ analytics });
    },
  },
};
require.cache[filename] = mockedModule;

const {
  getSeoDraftBudgetLimit,
  reserveSeoDraftSpend,
  settleSeoDraftSpend,
  summarizeSeoDraftSpend,
} =
  require("../lib/ai-usage-budget") as typeof import("../lib/ai-usage-budget");

const variables = [
  "SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS",
  "SEO_DRAFT_CONTEXT_WINDOW_TOKENS",
  "SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION",
  "SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION",
] as const;
const originals = variables.map((name) => process.env[name]);

async function main() {
  for (const name of variables) delete process.env[name];
  assert.equal(await reserveSeoDraftSpend(5000), null);
  for (const value of ["0", "-1", "1.5", " 5", "9007199254740992"]) {
    process.env.SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS = value;
    assert.equal(getSeoDraftBudgetLimit(), null);
  }
  process.env.SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS = "226875";
  process.env.SEO_DRAFT_CONTEXT_WINDOW_TOKENS = "271999";
  process.env.SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION = "825000";
  process.env.SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION = "4950000";
  assert.equal(
    await reserveSeoDraftSpend(500),
    null,
    "understated context must deny inference",
  );
  process.env.SEO_DRAFT_CONTEXT_WINDOW_TOKENS = "272000";
  process.env.SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION = "824999";
  assert.equal(
    await reserveSeoDraftSpend(500),
    null,
    "understated input price must deny inference",
  );
  process.env.SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION = "825000";
  process.env.SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION = "4949999";
  assert.equal(
    await reserveSeoDraftSpend(500),
    null,
    "understated output price must deny inference",
  );
  process.env.SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION = "4950000";
  const first = await reserveSeoDraftSpend(500);
  assert.ok(first);
  assert.equal(first.reservedMicros, 226875);
  assert.equal(
    await reserveSeoDraftSpend(500),
    null,
    "full budget must deny another request",
  );
  await settleSeoDraftSpend(first, { input_tokens: 100, output_tokens: 50 });
  const summary = summarizeSeoDraftSpend(entries, 226875);
  assert.equal(summary.confirmedMicros, 330);
  assert.equal(summary.heldMicros, 226875);
  assert.equal(summary.remainingMicros, 0);
  assert.equal(summary.unresolvedCount, 0);
  assert.equal(
    await reserveSeoDraftSpend(500),
    null,
    "settlement must retain the conservative hold",
  );

  entries.length = 0;
  const unresolved = await reserveSeoDraftSpend(500);
  assert.ok(unresolved);
  await settleSeoDraftSpend(unresolved, undefined);
  assert.equal(summarizeSeoDraftSpend(entries, 226875).unresolvedCount, 1);
  const later = new Date();
  later.setUTCMonth(later.getUTCMonth() + 2);
  assert.equal(
    summarizeSeoDraftSpend(entries, 226875, later).heldMicros,
    226875,
  );
  await settleSeoDraftSpend(unresolved, {
    input_tokens: 272001,
    output_tokens: 1,
  });
  assert.equal(summarizeSeoDraftSpend(entries, 226875).unresolvedCount, 1);
  failTransaction = true;
  assert.equal(
    await reserveSeoDraftSpend(500),
    null,
    "transaction conflicts must deny inference",
  );
  failTransaction = false;
  assert.throws(
    () =>
      summarizeSeoDraftSpend(
        [{ timestamp: new Date(), eventData: { reservedMicros: -1 } }],
        226875,
      ),
    /InvalidSeoSpendRecord/,
  );
  console.log("SEO draft budget tests passed");
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    variables.forEach((name, index) => {
      const value = originals[index];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    });
  });
