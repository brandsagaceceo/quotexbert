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

let actor = "contractor-1";
let quotedValueCents: number | null = null;
type Entry = { id: string; contractorId: string; savedProjectId: string; basis: string; category: string; amountCents: number; description: string; occurredOn: Date; receiptPath: string | null };
const entries: Entry[] = [];
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => ({ id: actor, role: "contractor", isActive: true }) },
  savedProject: {
    findFirst: async ({ where }: { where: { id: string; homeownerId: null; privateCustomer: { contractorId: string } } }) => {
      assert.equal(where.homeownerId, null);
      return where.id === "project-1" && where.privateCustomer.contractorId === "contractor-1" ? { id: "project-1", title: "Kitchen", contractorQuotedValueCents: quotedValueCents } : null;
    },
    updateMany: async ({ where, data }: { where: { id: string; homeownerId: null; privateCustomer: { contractorId: string } }; data: { contractorQuotedValueCents: number | null } }) => {
      assert.equal(where.homeownerId, null);
      if (where.id !== "project-1" || where.privateCustomer.contractorId !== "contractor-1") return { count: 0 };
      quotedValueCents = data.contractorQuotedValueCents; return { count: 1 };
    },
  },
  contractorJobFinancialEntry: {
    findMany: async ({ where }: { where: { contractorId: string; savedProjectId: string } }) =>
      entries.filter((entry) => entry.contractorId === where.contractorId && entry.savedProjectId === where.savedProjectId),
    groupBy: async ({ where }: { where: { contractorId: string; savedProjectId: string } }) => {
      const sums = new Map<string, number>();
      entries.filter((entry) => entry.contractorId === where.contractorId && entry.savedProjectId === where.savedProjectId)
        .forEach((entry) => sums.set(`${entry.basis}:${entry.category}`, (sums.get(`${entry.basis}:${entry.category}`) ?? 0) + entry.amountCents));
      return [...sums].map(([key, amountCents]) => { const [basis, category] = key.split(":"); return { basis, category, _sum: { amountCents } }; });
    },
    create: async ({ data }: { data: Omit<Entry, "id"> }) => {
      assert.equal(data.contractorId, "contractor-1");
      assert.equal(data.savedProjectId, "project-1");
      assert.equal("jobId" in data, false);
      const entry = { ...data, id: `entry-${entries.length + 1}`, receiptPath: null };
      entries.push(entry); return { id: entry.id };
    },
    findFirst: async ({ where }: { where: { id: string; savedProjectId: string; contractorId: string } }) =>
      entries.find((entry) => entry.id === where.id && entry.savedProjectId === where.savedProjectId && entry.contractorId === where.contractorId) ?? null,
    updateMany: async ({ where, data }: { where: { id: string; savedProjectId: string; contractorId: string; receiptPath?: null; savedProject: { homeownerId: null; privateCustomer: { contractorId: string } } }; data: Partial<Entry> }) => {
      assert.deepEqual(where.savedProject, { homeownerId: null, privateCustomer: { contractorId: actor } });
      const entry = entries.find((item) => item.id === where.id && item.savedProjectId === where.savedProjectId && item.contractorId === where.contractorId && (where.receiptPath !== null || item.receiptPath === null));
      if (!entry) return { count: 0 };
      Object.assign(entry, data); return { count: 1 };
    },
    deleteMany: async ({ where }: { where: { id: string; savedProjectId: string; contractorId: string; receiptPath: null; savedProject: { homeownerId: null; privateCustomer: { contractorId: string } } } }) => {
      assert.equal(where.receiptPath, null);
      assert.deepEqual(where.savedProject, { homeownerId: null, privateCustomer: { contractorId: actor } });
      const index = entries.findIndex((entry) => entry.id === where.id && entry.savedProjectId === where.savedProjectId && entry.contractorId === where.contractorId && entry.receiptPath === null);
      if (index < 0) return { count: 0 };
      entries.splice(index, 1); return { count: 1 };
    },
  },
} });
const route = require("../app/api/contractor/projects/[id]/finances/route") as typeof import("../app/api/contractor/projects/[id]/finances/route");
const entryRoute = require("../app/api/contractor/projects/[id]/finances/[entryId]/route") as typeof import("../app/api/contractor/projects/[id]/finances/[entryId]/route");
const quoteRoute = require("../app/api/contractor/projects/[id]/finances/quote/route") as typeof import("../app/api/contractor/projects/[id]/finances/quote/route");
const params = { params: Promise.resolve({ id: "project-1" }) };
const entryParams = { params: Promise.resolve({ id: "project-1", entryId: "entry-1" }) };
const input = { basis: "actual", category: "materials", amountCents: 5000, description: "Supplies", occurredOn: "2026-03-01" };
const request = (method: string, body?: object) => new Request("http://localhost", { method, ...(body ? { body: JSON.stringify(body) } : {}) });

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_CRM_ENABLED = "true";
  process.env.CONTRACTOR_CRM_DATABASE_READY = "true";
  process.env.CONTRACTOR_CRM_PREVIEW_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECTS_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECTS_DATABASE_READY = "true";
  process.env.CONTRACTOR_FINANCES_ENABLED = "true";
  process.env.CONTRACTOR_FINANCES_DATABASE_READY = "true";
  process.env.CONTRACTOR_FINANCES_PREVIEW_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECT_FINANCES_ENABLED = "true";
  delete process.env.CONTRACTOR_CUSTOMER_PROJECT_FINANCES_DATABASE_READY;
  assert.equal((await route.GET(request("GET"), params)).status, 503);
  process.env.CONTRACTOR_CUSTOMER_PROJECT_FINANCES_DATABASE_READY = "true";
  actor = "other";
  assert.equal((await route.GET(request("GET"), params)).status, 404);
  assert.equal((await route.POST(request("POST", input), params)).status, 404);
  assert.equal((await quoteRoute.PUT(request("PUT", { quotedValueCents: 50000 }), params)).status, 404);
  actor = "contractor-1";
  assert.equal((await quoteRoute.PUT(request("PUT", { quotedValueCents: -1 }), params)).status, 400);
  assert.equal((await quoteRoute.PUT(request("PUT", { quotedValueCents: 50000.5 }), params)).status, 400);
  assert.equal((await quoteRoute.PUT(request("PUT", { quotedValueCents: 50000 }), params)).status, 200);
  assert.equal((await route.POST(request("POST", { ...input, amountCents: 0 }), params)).status, 400);
  assert.equal((await route.POST(request("POST", input), params)).status, 201);
  assert.equal((await route.POST(request("POST", { ...input, category: "revenue", amountCents: 12000 }), params)).status, 201);
  assert.equal((await route.POST(request("POST", { ...input, basis: "estimated", amountCents: 3000 }), params)).status, 201);
  const response = await route.GET(request("GET"), params);
  const result = await response.json();
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(result.receiptUploadsEnabled, false);
  process.env.CONTRACTOR_RECEIPTS_ENABLED = "true";
  process.env.CONTRACTOR_RECEIPT_REGISTRY_DATABASE_READY = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECT_RECEIPTS_ENABLED = "true";
  delete process.env.CONTRACTOR_CUSTOMER_PROJECT_RECEIPTS_RETENTION_READY;
  assert.equal((await (await route.GET(request("GET"), params)).json()).receiptUploadsEnabled, false);
  process.env.CONTRACTOR_CUSTOMER_PROJECT_RECEIPTS_RETENTION_READY = "true";
  assert.equal((await (await route.GET(request("GET"), params)).json()).receiptUploadsEnabled, true);
  assert.equal(result.quotedValueCents, 50000);
  assert.deepEqual(result.quotes, []);
  assert.deepEqual(result.totals.map((entry: { amountCents: number }) => entry.amountCents), [5000, 12000, 3000]);
  assert.equal((await entryRoute.PATCH(request("PATCH", { ...input, amountCents: 6000 }), entryParams)).status, 200);
  assert.equal(entries[0]?.amountCents, 6000);
  entries[0].receiptPath = "private-receipt";
  assert.equal((await entryRoute.PATCH(request("PATCH", { ...input, amountCents: 7000 }), entryParams)).status, 200);
  assert.equal((await entryRoute.PATCH(request("PATCH", { ...input, basis: "estimated" }), entryParams)).status, 409);
  assert.equal((await entryRoute.DELETE(request("DELETE"), entryParams)).status, 409);
  entries[0].receiptPath = null;
  actor = "other";
  assert.equal((await entryRoute.DELETE(request("DELETE"), entryParams)).status, 404);
  actor = "contractor-1";
  assert.equal((await quoteRoute.PUT(request("PUT", { quotedValueCents: null }), params)).status, 200);
  assert.equal(quotedValueCents, null);
  assert.equal((await entryRoute.DELETE(request("DELETE"), entryParams)).status, 200);
  assert.equal((await entryRoute.DELETE(request("DELETE"), entryParams)).status, 404);
  console.log("Private project finance gates, ownership and recorded amounts checks passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
