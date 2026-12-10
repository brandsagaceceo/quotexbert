import assert from "node:assert/strict";
import test from "node:test";

let updates = 0;
const created: { source: string; creditsDelta: number }[] = [];
const tx = {
  leadCreditWallet: {
    upsert: async () => ({ id: "wallet", balanceCredits: 100 }),
    updateMany: async () => { updates++; return { count: 1 }; },
    findUniqueOrThrow: async () => ({ balanceCredits: 70 }),
  },
  leadCreditTransaction: {
    findUnique: async () => null,
    aggregate: async ({ where }: { where: { source: string } }) => {
      assert.equal(where.source, "administrative");
      return { _sum: { creditsDelta: 30 } };
    },
    create: async ({ data }: { data: { source: string; creditsDelta: number } }) => {
      created.push(data);
    },
  },
};
const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mockModule(specifier: string, exports: Record<string, unknown>) {
  const filename = require.resolve(specifier);
  const mock = new moduleConstructor(filename);
  mock.filename = filename;
  mock.loaded = true;
  mock.exports = exports;
  require.cache[filename] = mock;
}
mockModule("@/lib/prisma", {
  prisma: { $transaction: async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx) },
});
mockModule("@/lib/subscription-access", { hasClaimableCategoryEntitlement: () => false });
const { postLeadCreditEntry } = require("../lib/contractor-credits") as typeof import("../lib/contractor-credits");

test("negative lead adjustments cannot consume credits from another source", async () => {
  process.env.LEAD_CREDITS_ENABLED = "true";
  process.env.LEAD_CREDITS_DATABASE_READY = "true";
  const input = {
    contractorId: "contractor", kind: "adjustment" as const, source: "administrative" as const,
    creditsDelta: -31, idempotencyKey: "test-adjustment",
  };
  assert.equal((await postLeadCreditEntry(input)).status, "insufficient_balance");
  assert.equal(updates, 0);
  assert.equal(created.length, 0);
  assert.equal((await postLeadCreditEntry({ ...input, creditsDelta: -30 })).status, "applied");
  assert.equal(updates, 1);
  assert.ok(created[0]);
  assert.equal(created[0].source, "administrative");
  assert.equal(created[0].creditsDelta, -30);
});
