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
let customerSelect: Record<string, boolean> = {};
type RecordRow = {
  id: string; contractorId: string; homeownerId: string | null; name: string;
  email: string | null; phone: string | null; source: string; status: string;
  notes: string; nextFollowUpAt: Date | null; updatedAt: Date;
};
const rows: RecordRow[] = [];
const projects = [
  { id: "owned", contractorId: "contractor-1", homeownerId: "homeowner", isSeeded: false },
  { id: "other", contractorId: "contractor-2", homeownerId: "other-homeowner", isSeeded: false },
  { id: "seed", contractorId: "contractor-1", homeownerId: "seed-homeowner", isSeeded: true },
];
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => ({ id: actor, role, isActive: true }) },
  contractorCustomer: {
    findFirst: async ({ where }: { where: { id: string; contractorId: string } }) =>
      rows.find((row) => row.id === where.id && row.contractorId === where.contractorId) ?? null,
    findMany: async ({ where, cursor, select }: { where: { contractorId: string; nextFollowUpAt?: { lte: Date } }; cursor?: { id: string }; select: Record<string, boolean> }) => {
      if (!where.nextFollowUpAt) customerSelect = select;
      const filtered = rows.filter((row) =>
        row.contractorId === where.contractorId && (!where.nextFollowUpAt ||
          (row.nextFollowUpAt !== null && row.nextFollowUpAt <= where.nextFollowUpAt.lte && ["new", "active"].includes(row.status))));
      return cursor ? filtered.slice(filtered.findIndex((row) => row.id === cursor.id) + 1) : filtered;
    },
    create: async ({ data }: { data: Omit<RecordRow, "id" | "updatedAt"> }) => {
      const row = { ...data, id: `customer-${rows.length + 1}`, updatedAt: new Date() };
      rows.push(row);
      return { id: row.id };
    },
    updateMany: async ({ where, data }: { where: { id: string; contractorId: string }; data: Partial<RecordRow> }) => {
      const row = rows.find((item) => item.id === where.id && item.contractorId === where.contractorId);
      if (!row) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    },
  },
  conversation: {
    findFirst: async ({ where }: { where: { id: string; contractorId: string; job: { isSeeded: boolean } } }) =>
      projects.find((item) => item.id === where.id && item.contractorId === where.contractorId && item.isSeeded === where.job.isSeeded) ?? null,
    findMany: async ({ where }: { where: { contractorId: string; homeownerId: { in: string[] }; job: { isSeeded: boolean } } }) =>
      projects.filter((item) => item.contractorId === where.contractorId && where.homeownerId.in.includes(item.homeownerId) && item.isSeeded === where.job.isSeeded)
        .map((item) => ({ id: item.id, homeownerId: item.homeownerId, job: { id: item.id, title: "Project", status: "assigned" } })),
  },
} });

const routes = require("../app/api/contractor/customers/route") as typeof import("../app/api/contractor/customers/route");
const individual = require("../app/api/contractor/customers/[id]/route") as typeof import("../app/api/contractor/customers/[id]/route");
const body = { name: "Customer", email: "", phone: "", notes: "Private", status: "new", nextFollowUpAt: "" };
const request = (value: object, method = "POST") => new Request("http://localhost/api/contractor/customers", { method, body: JSON.stringify(value) });
const getRequest = () => new Request("http://localhost/api/contractor/customers");

async function main() {
  process.env.VERCEL_ENV = "preview";
  delete process.env.CONTRACTOR_CRM_ENABLED;
  assert.equal((await routes.GET(getRequest())).status, 503);
  process.env.CONTRACTOR_CRM_ENABLED = "true";
  process.env.CONTRACTOR_CRM_DATABASE_READY = "true";
  assert.equal((await routes.GET(getRequest())).status, 503);
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_CRM_PREVIEW_ENABLED = "true";
  role = "homeowner";
  assert.equal((await routes.GET(getRequest())).status, 403);
  role = "contractor";
  assert.equal((await routes.POST(request({ ...body, source: "manual" }))).status, 201);
  assert.equal((await routes.POST(request({ ...body, source: "external" }))).status, 201);
  assert.equal((await routes.POST(request({ ...body, source: "quotexbert", conversationId: "other" }))).status, 404);
  assert.equal((await routes.POST(request({ ...body, source: "quotexbert", conversationId: "seed" }))).status, 404);
  assert.equal((await routes.POST(request({ ...body, source: "quotexbert", conversationId: "owned" }))).status, 201);
  assert.equal((await routes.POST(request({ ...body, email: "bad", source: "manual" }))).status, 400);
  assert.equal((await routes.POST(request({ ...body, nextFollowUpAt: "2026-02-30T00:00:00.000Z", source: "manual" }))).status, 400);
  assert.equal(rows[0]?.homeownerId, null);
  assert.equal(rows[1]?.homeownerId, null);
  assert.equal(rows[2]?.homeownerId, "homeowner");
  const list = await (await routes.GET(getRequest())).json();
  assert.equal(customerSelect.inquiryConsentAt, undefined);
  process.env.CONTRACTOR_CUSTOMER_INQUIRIES_CONSENT_DATABASE_READY = "true";
  await routes.GET(getRequest());
  assert.equal(customerSelect.inquiryConsentAt, true);
  assert.equal(customerSelect.inquiryConsentVersion, true);
  delete process.env.CONTRACTOR_CUSTOMER_INQUIRIES_CONSENT_DATABASE_READY;
  assert.equal(list.customers.length, 3);
  assert.equal(list.customers[2].projects[0].conversationId, "owned");
  actor = "contractor-2";
  assert.equal((await (await routes.GET(getRequest())).json()).customers.length, 0);
  assert.equal((await individual.PATCH(request(body, "PATCH"), { params: Promise.resolve({ id: "customer-1" }) })).status, 404);
  actor = "contractor-1";
  assert.equal((await individual.PATCH(request({ ...body, status: "active" }, "PATCH"), { params: Promise.resolve({ id: "customer-1" }) })).status, 200);
  assert.equal(rows[0]?.status, "active");
  assert.equal((await individual.PATCH(request({ ...body, status: "active", nextFollowUpAt: "2020-01-01T12:00:00.000Z" }, "PATCH"), { params: Promise.resolve({ id: "customer-1" }) })).status, 200);
  assert.equal((await individual.PATCH(request({ ...body, status: "completed", nextFollowUpAt: "2020-01-01T12:00:00.000Z" }, "PATCH"), { params: Promise.resolve({ id: "customer-2" }) })).status, 200);
  const followUps = await (await routes.GET(getRequest())).json();
  assert.deepEqual(followUps.followUps.map((item: { id: string }) => item.id), ["customer-1"]);
  actor = "contractor-2";
  assert.equal((await (await routes.GET(getRequest())).json()).followUps.length, 0);
  actor = "contractor-1";
  for (let i = 0; i < 103; i++) rows.push({ id: `extra-${i}`, contractorId: actor, homeownerId: null, name: `Customer ${i}`,
    email: null, phone: null, source: "manual", status: "new", notes: "", nextFollowUpAt: null, updatedAt: new Date() });
  const first = await (await routes.GET(getRequest())).json();
  assert.equal(first.customers.length, 100);
  assert.equal(first.hasMoreCustomers, true);
  const second = await (await routes.GET(new Request(`http://localhost?cursor=${encodeURIComponent(first.nextCustomerCursor)}`))).json();
  assert.equal(second.customers.length, 6);
  assert.equal(second.hasMoreCustomers, false);
  assert.equal(new Set([...first.customers, ...second.customers].map((customer: { id: string }) => customer.id)).size, 106);
  assert.equal((await routes.GET(new Request("http://localhost?cursor="))).status, 400);
  assert.equal((await routes.GET(new Request("http://localhost?cursor=missing"))).status, 409);
  actor = "contractor-2";
  assert.equal((await routes.GET(new Request(`http://localhost?cursor=${encodeURIComponent(first.nextCustomerCursor)}`))).status, 409);
  console.log("Contractor CRM gate, ownership and input checks passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
