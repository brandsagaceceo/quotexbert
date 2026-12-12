import assert from "node:assert/strict";

const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

interface Entry {
  id: string;
  eventName: string;
  timestamp: Date;
  eventData: { reservedUsdMicros: number; actualUsdMicros: number | null; settledAt: string | null; streamClaimedAt?: string | null };
}
const entries: Entry[] = [];
const tx = {
  voiceReceptionistSettings: { findUnique: async () => ({ monthlyBudgetUsdMicros: 100, enabled: false }) },
  analytics: {
    findMany: async () => entries,
    findUnique: async ({ where }: { where: { id: string } }) => entries.find((entry) => entry.id === where.id) || null,
    create: async ({ data }: { data: Omit<Entry, "timestamp"> }) => {
      if (entries.some((entry) => entry.id === data.id)) throw new Error("Unique constraint");
      entries.push({ ...data, timestamp: new Date() });
    },
    update: async ({ where, data }: { where: { id: string }; data: Pick<Entry, "eventData"> }) => {
      const entry = entries.find((item) => item.id === where.id);
      if (!entry) throw new Error("Missing record");
      entry.eventData = data.eventData;
    },
  },
};
let queue: Promise<unknown> = Promise.resolve();
mock("@/lib/prisma", {
  prisma: {
    $transaction: (fn: (value: typeof tx) => Promise<unknown>, options: { isolationLevel: string }) => {
      assert.equal(options.isolationLevel, "Serializable");
      const next = queue.then(() => fn(tx));
      queue = next.catch(() => undefined);
      return next;
    },
  },
});
const {
  summarizeVoiceBudget, reserveVoiceCallBudget, settleVoiceCallBudget, claimVoiceCallBudget,
} = require("../lib/voice-receptionist/budget") as typeof import("../lib/voice-receptionist/budget");

const sample = (
  id: string, timestamp: string, reservedUsdMicros: number,
  actualUsdMicros: number | null, settledAt: string | null,
) => ({ id, timestamp: new Date(timestamp), eventData: { reservedUsdMicros, actualUsdMicros, settledAt } });

async function main() {
  const now = new Date("2026-12-10T00:00:00Z");
  const summary = summarizeVoiceBudget([
    sample("unresolved", "2026-11-01T00:00:00Z", 20, null, null),
    sample("old", "2026-11-01T00:00:00Z", 50, 40, "2026-11-02T00:00:00Z"),
    sample("settled", "2026-11-30T00:00:00Z", 30, 35, "2026-12-01T00:00:00Z"),
  ], 100, now);
  assert.deepEqual(summary, {
    limitUsdMicros: 100, heldUsdMicros: 55, actualUsdMicros: 35,
    remainingUsdMicros: 45, unresolvedCount: 1, exceededCount: 1,
  });
  assert.throws(() => summarizeVoiceBudget([
    sample("invalid", "2026-12-01T00:00:00Z", 1, null, "2026-12-02T00:00:00Z"),
  ], 100, now));
  assert.throws(() => summarizeVoiceBudget([
    sample("overflow1", "2026-12-01T00:00:00Z", Number.MAX_SAFE_INTEGER, null, null),
    sample("overflow2", "2026-12-01T00:00:00Z", 1, null, null),
  ], 100, now));

  const previous = {
    vercel: process.env.VERCEL_ENV,
    gate: process.env.VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY,
    key: process.env.VOICE_RECEPTIONIST_CALL_HASH_KEY,
  };
  try {
    process.env.VERCEL_ENV = "preview";
    process.env.VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY = "true";
    process.env.VOICE_RECEPTIONIST_CALL_HASH_KEY = "a".repeat(64);
    const firstSid = `CA${"1".repeat(32)}`;
    const otherSid = `CA${"2".repeat(32)}`;
    const [first, second] = await Promise.all([
      reserveVoiceCallBudget(firstSid, 60), reserveVoiceCallBudget(otherSid, 60),
    ]);
    assert.equal(first.reserved, true);
    assert.deepEqual(second, { reserved: false, reason: "budget" });
    assert.deepEqual(await reserveVoiceCallBudget(firstSid, 1), { reserved: false, reason: "duplicate" });
    if (!first.reserved) throw new Error("Expected reservation.");
    assert.equal(first.reservationId.includes(firstSid), false);
    await assert.rejects(claimVoiceCallBudget(first.reservationId, otherSid), /Identity/);
    assert.equal(await claimVoiceCallBudget(first.reservationId, firstSid), true);
    assert.equal(await claimVoiceCallBudget(first.reservationId, firstSid), false);
    assert.deepEqual(await settleVoiceCallBudget(first.reservationId, 80), { exceededReservation: true });
    await assert.rejects(settleVoiceCallBudget(first.reservationId, 1), /AlreadySettled/);
    assert.deepEqual(await reserveVoiceCallBudget(otherSid, 21), { reserved: false, reason: "budget" });
    const other = await reserveVoiceCallBudget(otherSid, 20);
    assert.equal(other.reserved, true);
    if (!other.reserved) throw new Error("Expected second reservation.");
    const claims = await Promise.all([
      claimVoiceCallBudget(other.reservationId, otherSid),
      claimVoiceCallBudget(other.reservationId, otherSid),
    ]);
    assert.deepEqual(claims, [true, false]);
    process.env.VERCEL_ENV = "production";
    await assert.rejects(reserveVoiceCallBudget(`CA${"3".repeat(32)}`, 1), /disabled/);
  } finally {
    for (const [name, value] of [
      ["VERCEL_ENV", previous.vercel],
      ["VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY", previous.gate],
      ["VOICE_RECEPTIONIST_CALL_HASH_KEY", previous.key],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  console.log("Voice receptionist preview budget tests passed.");
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
