import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports; require.cache[filename] = module;
}
let actor = "homeowner";
let queries = 0;
const job = { id: "job", homeownerId: "homeowner", contractorId: "contractor", acceptedById: "contractor", status: "in_progress", updatedAt: new Date("2026-01-01T00:00:00Z"), savedProject: null };
type Order = {
  id: string; jobId: string; homeownerId: string; contractorId: string; jobVersion: Date;
  requestedById: string; requestedByRole: string; title: string; scope: string; scheduleImpact: string;
  amountDeltaCents: number | null; status: string; createdAt: Date; respondedAt: Date | null; respondedById: string | null;
};
const orders: Order[] = [];
type OrderWhere = { id?: string; jobId: string; homeownerId: string; contractorId?: string; jobVersion?: Date; status?: string; requestedById?: string | { not: string }; job: { updatedAt: Date } };
const matches = (order: Order, where: OrderWhere) => {
  if ((where.id && where.id !== order.id) || where.jobId !== order.jobId || where.homeownerId !== order.homeownerId ||
      where.job.updatedAt.getTime() !== job.updatedAt.getTime() ||
      (where.contractorId && where.contractorId !== order.contractorId) ||
      (where.jobVersion && where.jobVersion.getTime() !== order.jobVersion.getTime()) ||
      (where.status && where.status !== order.status)) return false;
  if (typeof where.requestedById === "string" && where.requestedById !== order.requestedById) return false;
  if (typeof where.requestedById === "object" && where.requestedById.not === order.requestedById) return false;
  return true;
};
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => { queries++; return { role: actor === "homeowner" ? "homeowner" : "contractor", isActive: true }; } },
  lead: { findFirst: async () => ({ ...job }) },
  jobChangeOrder: {
    findFirst: async ({ where }: { where: OrderWhere }) => orders.find((order) => matches(order, where)) || null,
    findMany: async ({ where }: { where: OrderWhere }) => orders.filter((order) => matches(order, where)),
    create: async ({ data }: { data: Omit<Order, "id" | "jobId" | "status" | "createdAt" | "respondedAt" | "respondedById"> & { job: { connect: { id: string; updatedAt: Date } } } }) => {
      assert.equal(data.job.connect.id, job.id); assert.equal(data.job.connect.updatedAt.getTime(), job.updatedAt.getTime());
      const { job: _job, ...fields } = data;
      const order = { ...fields, id: `order-${orders.length + 1}`, jobId: job.id, status: "pending", createdAt: new Date(), respondedAt: null, respondedById: null };
      orders.push(order); return { id: order.id };
    },
    updateMany: async ({ where, data }: { where: OrderWhere; data: { status: string; respondedById: string; respondedAt: Date } }) => {
      const order = orders.find((item) => matches(item, where));
      if (!order) return { count: 0 };
      Object.assign(order, data); return { count: 1 };
    },
  },
} });
const route = require("../app/api/jobs/[id]/change-orders/route") as typeof import("../app/api/jobs/[id]/change-orders/route");
const params = { params: Promise.resolve({ id: "job" }) };
const request = (method: string, body?: unknown) => new Request("http://localhost", { method, ...(body ? { body: JSON.stringify(body) } : {}) });
const input = { title: " Extra tile ", scope: " Replace tile ", scheduleImpact: "Two days", amountDeltaCents: -12345 };

async function main() {
  delete process.env.JOB_CHANGE_ORDERS_ENABLED; delete process.env.JOB_CHANGE_ORDERS_DATABASE_READY;
  assert.equal((await route.GET(request("GET"), params)).status, 503); assert.equal(queries, 0);
  process.env.JOB_CHANGE_ORDERS_ENABLED = "true"; process.env.JOB_CHANGE_ORDERS_DATABASE_READY = "true";
  assert.equal((await route.POST(request("POST", { ...input, amountDeltaCents: 0.1 }), params)).status, 400);
  assert.equal((await route.POST(request("POST", { ...input, requestedById: "contractor" }), params)).status, 201);
  assert.equal(orders[0]?.requestedById, "homeowner"); assert.equal(orders[0]?.amountDeltaCents, -12345);
  assert.equal((await route.PATCH(request("PATCH", { id: "order-1", action: "approve" }), params)).status, 409);
  actor = "other";
  assert.equal((await route.GET(request("GET"), params)).status, 404);
  actor = "contractor";
  const response = await route.GET(request("GET"), params);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal((await response.json()).orders[0].canRespond, true);
  assert.equal((await route.PATCH(request("PATCH", { id: "order-1", action: "approve" }), params)).status, 200);
  assert.equal(orders[0]?.status, "approved"); assert.equal(orders[0]?.respondedById, "contractor");
  assert.equal((await route.PATCH(request("PATCH", { id: "order-1", action: "reject" }), params)).status, 409);
  assert.equal((await route.POST(request("POST", input), params)).status, 201);
  job.updatedAt = new Date("2026-01-02T00:00:00Z");
  actor = "homeowner";
  assert.equal((await route.PATCH(request("PATCH", { id: "order-2", action: "approve" }), params)).status, 409);
  const old = await (await route.GET(request("GET"), params)).json();
  assert.equal(old.orders.find((order: { id: string }) => order.id === "order-2").current, false);
  actor = "contractor";
  assert.equal((await (await route.GET(request("GET"), params)).json()).orders.length, 0);
  console.log("Change-order ownership, independent approval and stale-assignment checks passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
