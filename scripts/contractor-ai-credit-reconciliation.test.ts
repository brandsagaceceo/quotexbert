import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

const now = new Date("2026-12-10T12:00:00Z");
type Row = {
  idempotencyKey: string;
  usageId: string;
  creditsDelta: number;
  source: string;
  metadata: { meteringStatus: string; requestId: string; model: string };
  wallet: { contractorId: string | null };
  createdAt: Date;
};
const ai: Row[] = [];
const universal: Row[] = [];
const released: Array<{ operationId: string; items: Array<{ wallet: string; credits: number }> }> = [];
let failRelease = false;
const ids = {
  expired: "00000000-0000-4000-8000-000000000001",
  recent: "00000000-0000-4000-8000-000000000002",
  settled: "00000000-0000-4000-8000-000000000003",
  invalid: "00000000-0000-4000-8000-000000000004",
  failure: "00000000-0000-4000-8000-000000000005",
  universal: "00000000-0000-4000-8000-000000000006",
};
function row(requestId: string, source: string, ageMinutes: number): Row {
  const operationId = `contractor:${requestId}`;
  return {
    idempotencyKey: `contractor-ai-reserve:${operationId}:${source}`,
    usageId: `assistant:${operationId}:${source}`,
    creditsDelta: -10, source,
    metadata: { meteringStatus: "reserved", requestId, model: "model" },
    wallet: { contractorId: "contractor" },
    createdAt: new Date(now.getTime() - ageMinutes * 60_000),
  };
}
function findMany(rows: Row[]) {
  return async ({ where }: { where: { createdAt: { lte: Date } } }) =>
    rows.filter((entry) => entry.createdAt <= where.createdAt.lte &&
      entry.metadata.meteringStatus === "reserved");
}
mock("@/lib/prisma", { prisma: {
  aiCreditTransaction: { findMany: findMany(ai) },
  universalCreditTransaction: { findMany: findMany(universal) },
} });
const meter = require("../lib/ai-credit-meter") as typeof import("../lib/ai-credit-meter");
mock("@/lib/ai-credit-meter", {
  ...meter,
  releaseContractorAiCredits: async (reservation: typeof released[number]) => {
    if (failRelease && reservation.operationId.endsWith(ids.failure)) throw new Error("database failure");
    released.push(reservation);
  },
});
const service = require("../lib/contractor-ai-credit-reconciliation") as typeof import("../lib/contractor-ai-credit-reconciliation");
const route = require("../app/api/cron/contractor-ai-credit-reconciliation/route") as typeof import("../app/api/cron/contractor-ai-credit-reconciliation/route");

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.CRON_SECRET = "test-cron-secret";
  process.env.AI_PREPAID_CREDITS_ENABLED = "true";
  process.env.AI_PREPAID_CREDITS_DATABASE_READY = "true";
  delete process.env.CONTRACTOR_AI_CREDIT_RECONCILIATION_ENABLED;
  await assert.rejects(() => service.reconcileAiCreditReservations(now), /DISABLED/);
  assert.equal((await route.GET(new Request("http://localhost", { headers: { authorization: "Bearer wrong" } }))).status, 401);
  assert.equal((await route.GET(new Request("http://localhost", { headers: { authorization: "Bearer test-cron-secret" } }))).status, 503);
  process.env.CONTRACTOR_AI_CREDIT_RECONCILIATION_ENABLED = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_AI_CREDIT_RECONCILIATION_PREVIEW_ENABLED = "true";
  delete process.env.CONTRACTOR_AI_CREDIT_SPENDING_ENABLED;
  ai.push(row(ids.expired, "trial", 16), row(ids.recent, "trial", 14));
  const settled = row(ids.settled, "trial", 20);
  settled.metadata.meteringStatus = "settled";
  ai.push(settled);
  const malformed = row(ids.invalid, "trial", 20);
  malformed.usageId = "wrong";
  ai.push(malformed, row(ids.failure, "legacy", 20));
  universal.push(row(ids.universal, "purchased", 20));
  failRelease = true;
  const partial = await service.reconcileAiCreditReservations(now);
  assert.deepEqual(partial, { checked: 3, failed: 2, universalSkipped: true });
  assert.deepEqual(released.map((item) => item.operationId), [`contractor:${ids.expired}`]);
  const response = await route.GET(new Request("http://localhost", { headers: { authorization: "Bearer test-cron-secret" } }));
  assert.equal(response.status, 207);
  assert.equal((await response.json()).universalSkipped, true);
  process.env.UNIVERSAL_CREDITS_DATABASE_READY = "true";
  process.env.UNIVERSAL_AI_CREDIT_FALLBACK_DATABASE_READY = "true";
  process.env.UNIVERSAL_CREDITS_ENABLED = "true";
  ai.splice(0, ai.length);
  const complete = await service.reconcileAiCreditReservations(now);
  assert.deepEqual(complete, { checked: 1, failed: 0, universalSkipped: false });
  assert.deepEqual(released.find((item) => item.operationId === `contractor:${ids.universal}`)?.items, [{
    wallet: "universal",
    source: "purchased",
    usageId: `assistant:contractor:${ids.universal}:purchased`,
    idempotencyKey: `contractor-ai-reserve:contractor:${ids.universal}:purchased`,
    credits: 10,
  }]);
  console.log("Expired AI reservations are reconciled behind gates, with errors and skipped wallets reported");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
