import assert from "node:assert/strict";
import sharp from "sharp";
import { parseFinancialEntry } from "../lib/contractor-finances/policy";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let actor = "contractor-1";
let receiptPath: string | null = null;
let basis = "actual";
let category = "materials";
let entryOwner: "job" | "project" = "job";
let forceConflict = false;
let failWrite = false;
let cleanupBeforeAttach = false;
let uploads = 0;
let deletes = 0;
let sequence = 0;
const objects = new Map<string, { state: string; nextCheckAt: Date; contractorId: string; entryId: string }>();
let savedBytes = Buffer.alloc(0);
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
const db = {
  user: { findUnique: async () => ({ id: actor, role: "contractor", isActive: true }) },
  lead: { findFirst: async () => actor === "contractor-1" ? { id: "job", title: "Kitchen" } : null },
  savedProject: { findFirst: async ({ where }: { where: { id: string; privateCustomer: { contractorId: string } } }) =>
    where.id === "project" && where.privateCustomer.contractorId === "contractor-1"
      ? { id: "project", title: "Kitchen", contractorQuotedValueCents: null } : null },
  contractorJobFinancialEntry: {
    findFirst: async ({ where }: { where: { id: string; contractorId: string; jobId?: string; savedProjectId?: string; basis?: string; category?: { not: string } } }) => {
      if (where.id !== "entry" || where.contractorId !== "contractor-1" ||
        (entryOwner === "job" ? where.jobId !== "job" : where.savedProjectId !== "project")) return null;
      if (where.basis && where.basis !== basis) return null;
      if (where.category && where.category.not === category) return null;
      return { receiptPath };
    },
    updateMany: async ({ where, data }: { where: { id: string; contractorId: string; receiptPath?: string | null }; data: { receiptPath?: string | null; basis?: string; category?: string } }) => {
      if (failWrite) throw new Error("uncertain write");
      if (forceConflict || where.contractorId !== "contractor-1" || where.id !== "entry" ||
        (where.receiptPath !== undefined && where.receiptPath !== receiptPath)) return { count: 0 };
      if (data.receiptPath !== undefined) receiptPath = data.receiptPath;
      if (data.basis) basis = data.basis;
      if (data.category) category = data.category;
      return { count: 1 };
    },
  },
  contractorReceiptObject: {
    create: async ({ data }: { data: { pathname: string; nextCheckAt: Date; contractorId: string; entryId: string } }) => {
      objects.set(data.pathname, { state: "pending", nextCheckAt: data.nextCheckAt, contractorId: data.contractorId, entryId: data.entryId });
    },
    update: async ({ where, data }: { where: { pathname: string }; data: { state: string; nextCheckAt: Date } }) => {
      const object = objects.get(where.pathname);
      if (!object) throw new Error("Missing registry object");
      objects.set(where.pathname, { ...object, ...data });
    },
  },
  $queryRaw: async (_query: TemplateStringsArray, pathname: string) => {
    const object = objects.get(pathname);
    if (object && cleanupBeforeAttach) object.state = "deleting";
    return object ? [object] : [];
  },
};
mock("@/lib/prisma", { prisma: { ...db, $transaction: async (run: (tx: typeof db) => Promise<unknown>) => run(db) } });
mock("@/lib/upload", {
  createContractorReceiptPath: () => `receipt-${++sequence}`,
  uploadContractorReceipt: async (bytes: Buffer) => {
    assert.equal(objects.get(`receipt-${sequence}`)?.state, "pending");
    uploads++; savedBytes = Buffer.from(bytes);
  },
  getContractorReceipt: async (path: string) => path === receiptPath ? {
    blob: { contentType: "image/png" },
    stream: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(savedBytes)); controller.close(); } }),
  } : null,
  deleteContractorReceipt: async () => { deletes++; },
});
const route = require("../app/api/contractor/jobs/[id]/finances/[entryId]/receipt/route") as typeof import("../app/api/contractor/jobs/[id]/finances/[entryId]/receipt/route");
const projectRoute = require("../app/api/contractor/projects/[id]/finances/[entryId]/receipt/route") as typeof import("../app/api/contractor/projects/[id]/finances/[entryId]/receipt/route");
const update = require("../app/api/contractor/jobs/[id]/finances/[entryId]/route") as typeof import("../app/api/contractor/jobs/[id]/finances/[entryId]/route");
const params = { params: Promise.resolve({ id: "job", entryId: "entry" }) };
const photo = (bytes: Buffer, type = "image/png") => new Request("http://localhost/receipt", { method: "POST", headers: { "Content-Type": type }, body: new Uint8Array(bytes) });
const get = () => new Request("http://localhost/receipt");

async function main() {
  const input = { basis: "actual", category: "materials", amountCents: 1500, description: "Supplies", occurredOn: "2026-03-01", merchant: "Store", subtotalCents: 1200, taxCents: 300 };
  assert.equal(parseFinancialEntry(input)?.merchant, "Store");
  assert.equal(parseFinancialEntry({ ...input, taxCents: -1 }), null);
  assert.equal(parseFinancialEntry({ ...input, subtotalCents: 1.5 }), null);
  assert.equal(parseFinancialEntry({ ...input, basis: "estimated" }), null);
  process.env.VERCEL_ENV = "preview";
  process.env.CONTRACTOR_FINANCES_ENABLED = "true";
  process.env.CONTRACTOR_FINANCES_DATABASE_READY = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_FINANCES_PREVIEW_ENABLED = "true";
  process.env.CONTRACTOR_RECEIPT_REGISTRY_DATABASE_READY = "true";
  delete process.env.CONTRACTOR_RECEIPTS_ENABLED;
  assert.equal((await route.POST(photo(Buffer.from("invalid")), params)).status, 503);
  process.env.CONTRACTOR_RECEIPTS_ENABLED = "true";
  delete process.env.CONTRACTOR_RECEIPT_REGISTRY_DATABASE_READY;
  assert.equal((await route.POST(photo(Buffer.from("invalid")), params)).status, 503);
  process.env.CONTRACTOR_RECEIPT_REGISTRY_DATABASE_READY = "true";
  actor = "contractor-2";
  assert.equal((await route.POST(photo(Buffer.from("invalid")), params)).status, 404);
  actor = "contractor-1";
  assert.equal((await route.POST(photo(Buffer.from("invalid")), params)).status, 400);
  assert.equal((await route.POST(photo(Buffer.alloc(5 * 1024 * 1024 + 1)), params)).status, 400);
  assert.equal(uploads, 0);
  const bytes = await sharp({ create: { width: 10, height: 10, channels: 3, background: "red" } }).png().toBuffer();
  forceConflict = true;
  assert.equal((await route.POST(photo(bytes), params)).status, 409);
  assert.equal(deletes, 0);
  assert.equal(objects.get("receipt-1")?.state, "deleting");
  forceConflict = false;
  cleanupBeforeAttach = true;
  assert.equal((await route.POST(photo(bytes), params)).status, 409);
  assert.equal(receiptPath, null);
  cleanupBeforeAttach = false;
  assert.equal((await route.POST(photo(bytes), params)).status, 201);
  assert.deepEqual(savedBytes, bytes);
  assert.equal((await route.POST(photo(bytes), params)).status, 409);
  actor = "contractor-2";
  assert.equal((await route.GET(get(), params)).status, 404);
  actor = "contractor-1";
  const response = await route.GET(get(), params);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  const patch = new Request("http://localhost/entry", { method: "PATCH", body: JSON.stringify({ ...input, basis: "estimated", merchant: "", subtotalCents: null, taxCents: null }) });
  assert.equal((await update.PATCH(patch, params)).status, 409);
  assert.equal((await route.DELETE(get(), params)).status, 503);
  process.env.CONTRACTOR_RECEIPT_REMOVAL_ENABLED = "true";
  assert.equal((await route.DELETE(get(), params)).status, 503);
  process.env.CONTRACTOR_RECEIPT_RECONCILIATION_ENABLED = "true";
  process.env.CONTRACTOR_RECEIPT_RECONCILIATION_PREVIEW_ENABLED = "true";
  actor = "contractor-2";
  assert.equal((await route.DELETE(get(), params)).status, 404);
  actor = "contractor-1";
  const attached = receiptPath;
  assert.ok(attached);
  const registered = objects.get(attached);
  assert.ok(registered);
  registered.entryId = "different-entry";
  assert.equal((await route.DELETE(get(), params)).status, 409);
  assert.equal(receiptPath, attached);
  registered.entryId = "entry";
  forceConflict = true;
  assert.equal((await route.DELETE(get(), params)).status, 409);
  assert.equal(receiptPath, attached);
  assert.equal(objects.get(attached)?.state, "attached");
  forceConflict = false;
  assert.equal((await route.DELETE(get(), params)).status, 200);
  assert.equal(receiptPath, null);
  assert.equal(objects.get(attached)?.state, "deleting");
  assert.equal((await route.GET(get(), params)).status, 404);
  assert.equal(deletes, 0);
  receiptPath = "legacy-unregistered";
  assert.equal((await route.DELETE(get(), params)).status, 409);
  assert.equal(receiptPath, "legacy-unregistered");
  receiptPath = null;
  failWrite = true;
  assert.equal((await route.POST(photo(bytes), params)).status, 500);
  assert.equal(deletes, 0);
  assert.equal(objects.get(`receipt-${sequence}`)?.state, "pending");
  failWrite = false;
  const projectParams = { params: Promise.resolve({ id: "project", entryId: "entry" }) };
  process.env.CONTRACTOR_CRM_ENABLED = "true";
  process.env.CONTRACTOR_CRM_DATABASE_READY = "true";
  process.env.CONTRACTOR_CRM_PREVIEW_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECTS_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECTS_DATABASE_READY = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECT_FINANCES_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECT_FINANCES_DATABASE_READY = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECT_RECEIPTS_ENABLED = "true";
  delete process.env.CONTRACTOR_CUSTOMER_PROJECT_RECEIPTS_RETENTION_READY;
  assert.equal((await projectRoute.POST(photo(bytes), projectParams)).status, 503);
  process.env.CONTRACTOR_CUSTOMER_PROJECT_RECEIPTS_RETENTION_READY = "true";
  actor = "contractor-2";
  assert.equal((await projectRoute.POST(photo(bytes), projectParams)).status, 404);
  actor = "contractor-1";
  const otherProject = { params: Promise.resolve({ id: "other-project", entryId: "entry" }) };
  assert.equal((await projectRoute.POST(photo(bytes), otherProject)).status, 404);
  assert.equal((await projectRoute.POST(photo(bytes), projectParams)).status, 404);
  entryOwner = "project";
  assert.equal((await projectRoute.POST(photo(bytes), projectParams)).status, 201);
  assert.deepEqual(savedBytes, bytes);
  const privateResponse = await projectRoute.GET(get(), projectParams);
  assert.equal(privateResponse.status, 200);
  assert.equal(privateResponse.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(Buffer.from(await privateResponse.arrayBuffer()), bytes);
  assert.equal((await route.GET(get(), params)).status, 404);
  assert.equal((await projectRoute.DELETE(get(), projectParams)).status, 200);
  assert.equal(receiptPath, null);
  console.log("Contractor receipt validation, privacy, conflict and uncertain-write checks passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
