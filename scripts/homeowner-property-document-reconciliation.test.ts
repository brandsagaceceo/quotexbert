import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports; require.cache[filename] = module;
}

type Registry = { documentId: string; propertyId: string; state: string; nextCheckAt: Date };
const objects = new Map<string, Registry>();
const documents = new Map<string, { propertyId: string; state: string }>();
const deleted: string[] = [];
const now = new Date("2026-12-10T12:00:00Z");
let failDelete = false;
function add(id: string, state: string, documentState: string | null, due = true) {
  objects.set(id, { documentId: id, propertyId: "property", state, nextCheckAt: new Date(now.getTime() + (due ? -1000 : 3600_000)) });
  if (documentState) documents.set(id, { propertyId: "property", state: documentState });
}
const tx = {
  $queryRaw: async (_query: TemplateStringsArray, id: string) => {
    const object = objects.get(id); return object ? [{ ...object }] : [];
  },
  homeownerPropertyDocument: {
    findFirst: async ({ where }: { where: { id: string; propertyId: string } }) => {
      const doc = documents.get(where.id); return doc?.propertyId === where.propertyId ? doc : null;
    },
    deleteMany: async ({ where }: { where: { id: string; propertyId: string; state: { in: string[] } } }) => {
      const doc = documents.get(where.id);
      if (!doc || doc.propertyId !== where.propertyId || !where.state.in.includes(doc.state)) return { count: 0 };
      documents.delete(where.id); return { count: 1 };
    },
  },
  homeownerPropertyDocumentObject: {
    update: async ({ where, data }: { where: { documentId: string }; data: { state?: string; nextCheckAt: Date } }) => {
      const object = objects.get(where.documentId);
      if (!object) throw new Error("Missing registry entry");
      Object.assign(object, data);
    },
  },
};
mock("@/lib/prisma", { prisma: {
  homeownerPropertyDocumentErasure: { findMany: async () => [] },
  homeownerPropertyDocumentObject: { findMany: async ({ where }: { where: { nextCheckAt: { lte: Date } } }) =>
    [...objects.values()].filter((item) => item.nextCheckAt <= where.nextCheckAt.lte).map(({ documentId }) => ({ documentId })).slice(0, 100) },
  $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx),
} });
mock("@/lib/upload", { deleteHomeownerDocument: async (_property: string, id: string) => {
  if (failDelete && id === "failed") throw new Error("Storage unavailable");
  deleted.push(id);
} });
const service = require("../lib/homeowner-property-document-reconciliation") as typeof import("../lib/homeowner-property-document-reconciliation");
const route = require("../app/api/cron/contractor-receipt-reconciliation/route") as typeof import("../app/api/cron/contractor-receipt-reconciliation/route");

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.CRON_SECRET = "test-cron-secret";
  process.env.HOMEOWNER_PROPERTY_DOCUMENTS_DATABASE_READY = "true";
  delete process.env.HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_ENABLED;
  delete process.env.CONTRACTOR_RECEIPT_RECONCILIATION_ENABLED;
  await assert.rejects(() => service.reconcilePropertyDocuments(now), /PROPERTY_DOCUMENT_RECONCILIATION_DISABLED/);
  assert.equal((await route.GET(new Request("http://localhost", { headers: { authorization: "Bearer wrong" } }))).status, 401);
  assert.equal((await route.GET(new Request("http://localhost", { headers: { authorization: "Bearer test-cron-secret" } }))).status, 503);
  process.env.HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_ENABLED = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_PREVIEW_ENABLED = "true";
  add("in-flight", "pending", "uploading", false);
  add("active", "attached", "active");
  add("stalled", "pending", "uploading");
  add("removed", "deleting", null);
  add("orphan", "attached", null);
  add("inconsistent", "deleting", "active");
  add("failed", "deleting", null);
  failDelete = true;
  const result = await service.reconcilePropertyDocuments(now);
  assert.deepEqual(result, { checked: 6, retained: 1, deletionAttempts: 4, erasuresChecked: 0, documentsRemoved: 0, failed: 2 });
  assert.deepEqual(deleted, ["stalled", "removed", "orphan"]);
  assert.equal(documents.has("stalled"), false);
  assert.equal(objects.get("stalled")?.state, "deleting");
  assert.equal(documents.get("active")?.state, "active");
  assert.equal(documents.get("inconsistent")?.state, "active");
  assert.equal(objects.get("in-flight")?.state, "pending");
  failDelete = false;
  await service.reconcilePropertyDocuments(new Date(now.getTime() + 2 * 86400_000));
  assert.equal(deleted.filter((id) => id === "stalled").length, 2);
  assert.ok(deleted.includes("failed"));
  assert.equal(objects.size, 7);
  for (const object of objects.values()) object.nextCheckAt = new Date(Date.now() + 86400_000);
  const response = await route.GET(new Request("http://localhost", { headers: { authorization: "Bearer test-cron-secret" } }));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).propertyDocuments, { checked: 0, retained: 0, deletionAttempts: 0, erasuresChecked: 0, documentsRemoved: 0, failed: 0 });
  console.log("Property cleanup retains active files, resolves interrupted uploads and retries tombstones");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
