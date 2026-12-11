import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports;
  require.cache[filename] = module;
}
let owner = "owner";
let queries = 0;
const records: Array<{ id: string; propertyId: string; title: string; notes: string; occurredOn: string | null; kind: string; contractorName: string; costCents: number | null }> = [];
type Where = { id: string; homeownerId: { in: string[] } };
const owns = (where: Where) => where.id === "property" && where.homeownerId.in.includes("owner");
mock("@/lib/homeowner-auth", { resolveHomeownerIdentity: async () => ({ success: true, homeownerIds: [owner] }) });
mock("@/lib/prisma", { prisma: {
  homeownerProperty: { findFirst: async ({ where }: { where: Where }) => { queries++; return owns(where) ? { id: "property" } : null; } },
  homeownerPropertyRecord: {
    findFirst: async ({ where }: { where: { id: string; property: Where } }) => owns(where.property) && records.some((item) => item.id === where.id) ? { id: where.id } : null,
    findMany: async ({ where }: { where: { property: Where } }) => owns(where.property) ? records : [],
    create: async ({ data }: { data: { property: { connect: Where }; title: string; notes: string; occurredOn: string | null; kind: string; contractorName: string; costCents: number | null } }) => {
      assert.equal(owns(data.property.connect), true);
      const { property: _property, ...fields } = data;
      const record = { id: "record", propertyId: "property", ...fields }; records.push(record); return record;
    },
    updateMany: async ({ where, data }: { where: { id: string; property: Where }; data: Partial<(typeof records)[number]> }) => {
      const record = owns(where.property) && records.find((item) => item.id === where.id);
      if (!record) return { count: 0 }; Object.assign(record, data); return { count: 1 };
    },
    deleteMany: async ({ where }: { where: { id: string; property: Where } }) => {
      const index = owns(where.property) ? records.findIndex((item) => item.id === where.id) : -1;
      if (index < 0) return { count: 0 }; records.splice(index, 1); return { count: 1 };
    },
  },
} });
const route = require("../app/api/homeowner/properties/[id]/records/route") as typeof import("../app/api/homeowner/properties/[id]/records/route");
const params = { params: Promise.resolve({ id: "property" }) };
const input = { kind: "renovation", title: " Kitchen ", occurredOn: "2026-02-28", contractorName: " Alex ", costCents: 10050, notes: " Final amount " };
const request = (method: string, body?: unknown) => new Request("http://localhost", { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
async function main() {
  for (const key of ["HOMEOWNER_PROPERTIES_ENABLED", "HOMEOWNER_PROPERTIES_DATABASE_READY", "HOMEOWNER_PROPERTY_RECORDS_ENABLED", "HOMEOWNER_PROPERTY_RECORDS_DATABASE_READY"]) delete process.env[key];
  assert.equal((await route.GET(request("GET"), params)).status, 503); assert.equal(queries, 0);
  for (const key of ["HOMEOWNER_PROPERTIES_ENABLED", "HOMEOWNER_PROPERTIES_DATABASE_READY", "HOMEOWNER_PROPERTY_RECORDS_ENABLED", "HOMEOWNER_PROPERTY_RECORDS_DATABASE_READY"]) process.env[key] = "true";
  owner = "other";
  assert.equal((await route.POST(request("POST", input), params)).status, 404);
  owner = "owner";
  assert.equal((await route.POST(request("POST", { ...input, occurredOn: "2026-02-30" }), params)).status, 400);
  assert.equal((await route.POST(request("POST", { ...input, costCents: -1 }), params)).status, 400);
  assert.equal((await route.POST(request("POST", { ...input, costCents: 1.5 }), params)).status, 400);
  assert.equal((await route.POST(request("POST", { ...input, kind: "invoice" }), params)).status, 400);
  assert.equal((await route.POST(request("POST", { ...input, propertyId: "other" }), params)).status, 201);
  assert.deepEqual(records[0], { id: "record", propertyId: "property", kind: "renovation", title: "Kitchen", occurredOn: "2026-02-28", contractorName: "Alex", costCents: 10050, notes: "Final amount" });
  const response = await route.GET(request("GET"), params);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal((await response.json()).records.length, 1);
  assert.equal((await route.PATCH(request("PATCH", { ...input, id: "record", kind: "maintenance", costCents: null }), params)).status, 200);
  owner = "other";
  assert.equal((await route.DELETE(request("DELETE", { id: "record" }), params)).status, 404);
  owner = "owner";
  assert.equal((await route.DELETE(request("DELETE", { id: "record" }), params)).status, 200);
  console.log("Property history gates, ownership, amounts and lifecycle passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
