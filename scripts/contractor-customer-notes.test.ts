import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports;
  require.cache[filename] = module;
}

let actor = "owner";
const notes: Array<{ id: string; customerId: string; body: string; createdAt: Date }> = [];
const owns = (id: string, contractorId: string) => id === "customer" && contractorId === "owner";
const txClient = {
  user: { findUnique: async () => ({ id: actor, role: "contractor", isActive: true }) },
  contractorCustomer: { findFirst: async ({ where }: { where: { id: string; contractorId: string } }) =>
    owns(where.id, where.contractorId) ? { id: where.id } : null },
  contractorCustomerNote: {
    findFirst: async ({ where }: { where: { id: string; customerId: string; customer: { contractorId: string } } }) =>
      owns(where.customerId, where.customer.contractorId) ? notes.find((note) => note.id === where.id && note.customerId === where.customerId) ?? null : null,
    findMany: async ({ where, cursor }: { where: { customerId: string; customer: { contractorId: string } }; cursor?: { id: string } }) => {
      if (!owns(where.customerId, where.customer.contractorId)) return [];
      const visible = notes.filter((note) => note.customerId === where.customerId);
      return visible.slice(cursor ? visible.findIndex((note) => note.id === cursor.id) + 1 : 0).slice(0, 101);
    },
    create: async ({ data }: { data: { customerId: string; body: string } }) => {
      const note = { ...data, id: `note-${notes.length}`, createdAt: new Date() };
      notes.push(note); return { id: note.id };
    },
    deleteMany: async ({ where }: { where: { id: string; customerId: string; customer: { contractorId: string } } }) => {
      const index = owns(where.customerId, where.customer.contractorId)
        ? notes.findIndex((note) => note.id === where.id && note.customerId === where.customerId) : -1;
      if (index < 0) return { count: 0 };
      notes.splice(index, 1); return { count: 1 };
    },
  },
  $queryRaw: async (_query: TemplateStringsArray, id: string, contractorId: string) =>
    owns(id, contractorId) ? [{ id }] : [],
};
const client = { ...txClient, $transaction: async (run: (tx: typeof txClient) => Promise<unknown>) => run(txClient) };
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma: client });
const route = require("../app/api/contractor/customers/[id]/notes/route") as typeof import("../app/api/contractor/customers/[id]/notes/route");
const deleteRoute = require("../app/api/contractor/customers/[id]/notes/[noteId]/route") as typeof import("../app/api/contractor/customers/[id]/notes/[noteId]/route");
const params = { params: Promise.resolve({ id: "customer" }) };
const deleteParams = { params: Promise.resolve({ id: "customer", noteId: "note-0" }) };
const request = (method: string, body?: unknown) => new Request("http://localhost", { method, ...(body ? { body: JSON.stringify(body) } : {}) });

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_CRM_ENABLED = "true";
  process.env.CONTRACTOR_CRM_DATABASE_READY = "true";
  process.env.CONTRACTOR_CRM_PREVIEW_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_NOTES_ENABLED = "true";
  delete process.env.CONTRACTOR_CUSTOMER_NOTES_DATABASE_READY;
  assert.equal((await route.GET(request("GET"), params)).status, 503);
  process.env.CONTRACTOR_CUSTOMER_NOTES_DATABASE_READY = "true";
  actor = "other";
  assert.equal((await route.GET(request("GET"), params)).status, 404);
  assert.equal((await route.POST(request("POST", { body: "private" }), params)).status, 404);
  actor = "owner";
  assert.equal((await route.POST(request("POST", { body: "   " }), params)).status, 400);
  assert.equal((await route.POST(request("POST", { body: "x".repeat(2001) }), params)).status, 400);
  assert.equal((await route.POST(request("POST", { body: "  Called customer  " }), params)).status, 201);
  assert.equal(notes[0]?.body, "Called customer");
  const response = await route.GET(request("GET"), params);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal((await response.json()).notes[0].body, "Called customer");
  actor = "other";
  assert.equal((await deleteRoute.DELETE(request("DELETE"), deleteParams)).status, 404);
  actor = "owner";
  assert.equal((await deleteRoute.DELETE(request("DELETE"), { params: Promise.resolve({ id: "other-customer", noteId: "note-0" }) })).status, 404);
  assert.equal((await deleteRoute.DELETE(request("DELETE"), deleteParams)).status, 200);
  assert.equal((await deleteRoute.DELETE(request("DELETE"), deleteParams)).status, 404);
  for (let i = 0; i < 101; i++) notes.push({ id: String(i), customerId: "customer", body: "Note", createdAt: new Date() });
  const limited = await (await route.GET(request("GET"), params)).json();
  assert.equal(limited.notes.length, 100);
  assert.equal(limited.nextCursor, "99");
  const older = await (await route.GET(new Request("http://localhost?cursor=99"), params)).json();
  assert.equal(older.notes.length, 1);
  assert.equal(older.notes[0].id, "100");
  assert.equal(older.nextCursor, null);
  assert.equal((await route.GET(new Request("http://localhost?cursor=missing"), params)).status, 409);
  console.log("Customer note gates, ownership, validation, deletion and limit checks passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
