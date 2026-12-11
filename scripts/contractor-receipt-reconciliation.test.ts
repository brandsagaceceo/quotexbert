import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports;
  require.cache[filename] = module;
}

const now = new Date("2026-12-10T12:00:00Z");
type ObjectRow = { pathname: string; contractorId: string; entryId: string; state: string; nextCheckAt: Date };
const objects = new Map<string, ObjectRow>();
const references = new Set<string>();
const deleted: string[] = [];
const expiredResults = [
  { contractorId: "owner", requestId: "expired", expiresAt: new Date("2026-12-10T11:00:00Z") },
  { contractorId: "owner", requestId: "current", expiresAt: new Date("2026-12-10T13:00:00Z") },
];
let failDelete = false;
function add(pathname: string, state: string, due: boolean, referenced = false) {
  objects.set(pathname, { pathname, contractorId: "owner", entryId: "entry", state,
    nextCheckAt: new Date(now.getTime() + (due ? -1000 : 3600_000)) });
  if (referenced) references.add(pathname);
}
const tx = {
  $queryRaw: async (_query: TemplateStringsArray, pathname: string) => {
    const row = objects.get(pathname); return row ? [{ ...row }] : [];
  },
  contractorJobFinancialEntry: { findFirst: async ({ where }: { where: { receiptPath: string } }) =>
    references.has(where.receiptPath) ? { id: "referenced-entry" } : null },
  contractorReceiptObject: { update: async ({ where, data }: { where: { pathname: string }; data: { state: string; nextCheckAt: Date } }) => {
    const row = objects.get(where.pathname);
    if (!row) throw new Error("missing");
    Object.assign(row, data);
  } },
};
mock("@/lib/prisma", { prisma: {
  contractorReceiptObject: { findMany: async ({ where }: { where: { nextCheckAt: { lte: Date } } }) =>
    [...objects.values()].filter((row) => row.nextCheckAt <= where.nextCheckAt.lte).map(({ pathname }) => ({ pathname })).slice(0, 100) },
  contractorReceiptAiResult: {
    findMany: async ({ where }: { where: { expiresAt: { lte: Date } } }) =>
      expiredResults.filter((item) => item.expiresAt <= where.expiresAt.lte)
        .map(({ contractorId, requestId }) => ({ contractorId, requestId })),
    deleteMany: async ({ where }: { where: { expiresAt: { lte: Date }; OR: Array<{ contractorId: string; requestId: string }> } }) => {
      let count = 0;
      for (let index = expiredResults.length - 1; index >= 0; index--) {
        const item = expiredResults[index];
        if (item && item.expiresAt <= where.expiresAt.lte && where.OR.some((key) => key.contractorId === item.contractorId && key.requestId === item.requestId)) {
          expiredResults.splice(index, 1); count++;
        }
      }
      return { count };
    },
  },
  $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx),
} });
mock("@/lib/upload", { deleteContractorReceipt: async (pathname: string) => {
  if (failDelete && pathname === "failed") throw new Error("storage unavailable");
  deleted.push(pathname);
} });
const service = require("../lib/contractor-finances/receipt-reconciliation") as typeof import("../lib/contractor-finances/receipt-reconciliation");
const route = require("../app/api/cron/contractor-receipt-reconciliation/route") as typeof import("../app/api/cron/contractor-receipt-reconciliation/route");

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.CRON_SECRET = "test-cron-secret";
  process.env.CONTRACTOR_RECEIPT_REGISTRY_DATABASE_READY = "true";
  delete process.env.CONTRACTOR_RECEIPT_AI_RESULT_DATABASE_READY;
  delete process.env.CONTRACTOR_RECEIPT_RECONCILIATION_ENABLED;
  await assert.rejects(() => service.reconcileContractorReceipts(now), /RECEIPT_RECONCILIATION_DISABLED/);
  assert.equal((await route.GET(new Request("http://localhost", { headers: { authorization: "Bearer wrong" } }))).status, 401);
  assert.equal((await route.GET(new Request("http://localhost", { headers: { authorization: "Bearer test-cron-secret" } }))).status, 503);
  process.env.CONTRACTOR_RECEIPT_RECONCILIATION_ENABLED = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_RECEIPT_RECONCILIATION_PREVIEW_ENABLED = "true";
  add("in-flight", "pending", false);
  add("referenced", "attached", true, true);
  add("pending-reference", "pending", true, true);
  add("orphan", "pending", true);
  add("removed-parent", "attached", true);
  add("inconsistent", "deleting", true, true);
  add("failed", "deleting", true);
  failDelete = true;
  const result = await service.reconcileContractorReceipts(now);
  assert.deepEqual(result, { checked: 6, retained: 2, deletionAttempts: 3, failed: 2 });
  assert.deepEqual(deleted, ["orphan", "removed-parent"]);
  assert.equal(objects.get("pending-reference")?.state, "attached");
  assert.equal(objects.get("orphan")?.state, "deleting");
  assert.equal(objects.get("inconsistent")?.state, "deleting");
  assert.equal(objects.get("in-flight")?.state, "pending");
  assert.equal(objects.size, 7);
  process.env.CONTRACTOR_RECEIPT_AI_RESULT_DATABASE_READY = "true";
  const cleanup = await service.reconcileContractorReceipts(now);
  assert.equal(cleanup.expiredAiResultsDeleted, 1);
  assert.deepEqual(expiredResults.map((item) => item.requestId), ["current"]);
  failDelete = false;
  const next = new Date(now.getTime() + 2 * 86400_000);
  await service.reconcileContractorReceipts(next);
  assert.ok(deleted.filter((path) => path === "orphan").length === 2);
  assert.ok(deleted.includes("failed"));
  assert.ok(!deleted.includes("referenced") && !deleted.includes("inconsistent"));
  const inconsistent = objects.get("inconsistent");
  assert.ok(inconsistent);
  inconsistent.nextCheckAt = new Date(0);
  const partial = await route.GET(new Request("http://localhost", { headers: { authorization: "Bearer test-cron-secret" } }));
  assert.equal(partial.status, 207);
  assert.equal((await partial.json()).success, false);
  console.log("Receipt reconciliation preserves references, defers in-flight objects and retries tombstones");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
