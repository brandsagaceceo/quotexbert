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
let role = "contractor";
type Entry = { id: string; contractorId: string; jobId: string; basis: string; category: string; amountCents: number; description: string; occurredOn: Date; receiptPath?: string };
const entries: Entry[] = [];
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => ({ id: actor, role, isActive: true }) },
  lead: { findFirst: async ({ where }: { where: { id: string; isSeeded: boolean; OR: Array<{ acceptedById: string | null; contractorId?: string }> } }) => {
    assert.deepEqual(where.OR, [{ acceptedById: actor }, { acceptedById: null, contractorId: actor }]);
    return where.id === "job-1" && actor === "contractor-1" && where.isSeeded === false ? { id: "job-1", title: "Kitchen" } : null;
  } },
  quote: { findMany: async ({ where }: { where: { contractorId: string; jobId: string; conversation: { contractorId: string; jobId: string } } }) => {
    assert.deepEqual(where, { contractorId: "contractor-1", jobId: "job-1", conversation: { contractorId: "contractor-1", jobId: "job-1" } });
    return [{ id: "quote", title: "Renovation", status: "accepted", version: 1, totalCost: 1000 }];
  } },
  contractorJobFinancialEntry: {
    findMany: async ({ where }: { where: { contractorId: string; jobId: string } }) =>
      entries.filter((entry) => entry.contractorId === where.contractorId && entry.jobId === where.jobId),
    groupBy: async ({ where }: { where: { contractorId: string; jobId: string } }) => {
      const sums = new Map<string, number>();
      entries.filter((entry) => entry.contractorId === where.contractorId && entry.jobId === where.jobId)
        .forEach((entry) => {
          const key = `${entry.basis}:${entry.category}`;
          sums.set(key, (sums.get(key) ?? 0) + entry.amountCents);
        });
      return [...sums].map(([key, amountCents]) => {
        const [basis, category] = key.split(":");
        return { basis, category, _sum: { amountCents } };
      });
    },
    create: async ({ data }: { data: Omit<Entry, "id"> }) => {
      const entry = { ...data, id: `entry-${entries.length + 1}` };
      entries.push(entry); return { id: entry.id };
    },
    updateMany: async ({ where, data }: { where: { id: string; jobId: string; contractorId: string }; data: Partial<Entry> }) => {
      const entry = entries.find((item) => item.id === where.id && item.jobId === where.jobId && item.contractorId === where.contractorId);
      if (!entry) return { count: 0 };
      Object.assign(entry, data); return { count: 1 };
    },
    deleteMany: async ({ where }: { where: { id: string; jobId: string; contractorId: string; receiptPath: null; job: { isSeeded: boolean; OR: Array<{ acceptedById: string | null; contractorId?: string }> } } }) => {
      assert.equal(where.job.isSeeded, false);
      assert.deepEqual(where.job.OR, [{ acceptedById: actor }, { acceptedById: null, contractorId: actor }]);
      const index = entries.findIndex((entry) => entry.id === where.id && entry.jobId === where.jobId && entry.contractorId === where.contractorId && !entry.receiptPath);
      if (index < 0) return { count: 0 };
      entries.splice(index, 1);
      return { count: 1 };
    },
    findFirst: async ({ where }: { where: { id: string; jobId: string; contractorId: string } }) =>
      entries.find((entry) => entry.id === where.id && entry.jobId === where.jobId && entry.contractorId === where.contractorId) ?? null,
  },
} });
const route = require("../app/api/contractor/jobs/[id]/finances/route") as typeof import("../app/api/contractor/jobs/[id]/finances/route");
const update = require("../app/api/contractor/jobs/[id]/finances/[entryId]/route") as typeof import("../app/api/contractor/jobs/[id]/finances/[entryId]/route");
const params = { params: Promise.resolve({ id: "job-1" }) };
const entryParams = { params: Promise.resolve({ id: "job-1", entryId: "entry-1" }) };
const body = { basis: "actual", category: "materials", amountCents: 12345, description: "Supplies", occurredOn: "2026-03-01" };
const request = (value: object, method = "POST") => new Request("http://localhost/finances", { method, body: JSON.stringify(value) });

async function main() {
  process.env.VERCEL_ENV = "preview";
  delete process.env.CONTRACTOR_FINANCES_ENABLED;
  assert.equal((await route.GET(new Request("http://localhost"), params)).status, 503);
  process.env.CONTRACTOR_FINANCES_ENABLED = "true";
  process.env.CONTRACTOR_FINANCES_DATABASE_READY = "true";
  assert.equal((await route.POST(request(body), params)).status, 503);
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_FINANCES_PREVIEW_ENABLED = "true";
  role = "homeowner";
  assert.equal((await route.POST(request(body), params)).status, 403);
  role = "contractor";
  assert.equal((await route.POST(request({ ...body, amountCents: 0 }), params)).status, 400);
  assert.equal((await route.POST(request({ ...body, amountCents: 12.5 }), params)).status, 400);
  assert.equal((await route.POST(request({ ...body, occurredOn: "2026-02-30" }), params)).status, 400);
  assert.equal((await route.POST(request({ ...body, basis: "estimated", category: "revenue" }), params)).status, 400);
  assert.equal((await route.POST(request(body), params)).status, 201);
  assert.equal((await route.POST(request({ ...body, category: "revenue", amountCents: 30000 }), params)).status, 201);
  assert.equal((await route.POST(request({ ...body, basis: "estimated", amountCents: 20000 }), params)).status, 201);
  if (!entries[0]) throw new Error("Missing test entry");
  entries[0].receiptPath = "private-path";
  const response = await route.GET(new Request("http://localhost"), params);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const data = await response.json();
  assert.deepEqual(data.totals, [
    { basis: "actual", category: "materials", amountCents: 12345 },
    { basis: "actual", category: "revenue", amountCents: 30000 },
    { basis: "estimated", category: "materials", amountCents: 20000 },
  ]);
  assert.equal(data.quotes[0].totalCost, 1000);
  assert.equal(data.entries[0].hasReceipt, true);
  assert.equal("receiptPath" in data.entries[0], false);
  actor = "contractor-2";
  assert.equal((await route.GET(new Request("http://localhost"), params)).status, 404);
  assert.equal((await update.PATCH(request(body, "PATCH"), entryParams)).status, 404);
  assert.equal((await update.DELETE(new Request("http://localhost", { method: "DELETE" }), entryParams)).status, 404);
  actor = "contractor-1";
  assert.equal((await update.PATCH(request({ ...body, amountCents: 20000 }, "PATCH"), entryParams)).status, 200);
  assert.equal(entries[0]?.amountCents, 20000);
  assert.equal((await update.DELETE(new Request("http://localhost", { method: "DELETE" }), entryParams)).status, 409);
  assert.equal(entries.length, 3);
  const revenueParams = { params: Promise.resolve({ id: "job-1", entryId: "entry-2" }) };
  assert.equal((await update.DELETE(new Request("http://localhost", { method: "DELETE" }), revenueParams)).status, 200);
  assert.equal((await update.DELETE(new Request("http://localhost", { method: "DELETE" }), revenueParams)).status, 404);
  const afterDelete = await (await route.GET(new Request("http://localhost"), params)).json();
  assert.equal(afterDelete.totals.some((total: { category: string }) => total.category === "revenue"), false);
  console.log("Contractor financial entry gate, scope, amounts and date checks passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
