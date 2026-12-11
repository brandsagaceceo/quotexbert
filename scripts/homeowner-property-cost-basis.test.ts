import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports; require.cache[filename] = module;
}
let owner = "owner";
let tick = 0;
const date = () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++));
type Fields = { kind: string; title: string; occurredOn: string | null; contractorName: string; costCents: number | null; notes: string };
type RecordRow = Fields & { id: string; propertyId: string; createdAt: Date; updatedAt: Date };
type Basis = { recordId: string; recordUpdatedAt: Date; basis: string };
const records: RecordRow[] = [];
const bases: Basis[] = [];
type Property = { id: string; homeownerId: { in: string[] } };
const owns = (property: Property) => property.id === "property" && property.homeownerId.in.includes("owner");
const tx = {
  homeownerProperty: { findFirst: async ({ where }: { where: Property }) => owns(where) ? { id: "property" } : null },
  homeownerPropertyRecord: {
    findMany: async ({ where }: { where: { property: Property } }) => owns(where.property) ? [...records] : [],
    create: async ({ data }: { data: Fields & { property: { connect: Property } } }) => {
      assert.ok(owns(data.property.connect));
      const { property: _property, ...fields } = data;
      const updatedAt = date();
      const record = { ...fields, id: `record${records.length + 1}`, propertyId: "property", createdAt: updatedAt, updatedAt };
      records.push(record); return record;
    },
    updateMany: async ({ where, data }: { where: { id: string; property: Property }; data: Fields }) => {
      const record = owns(where.property) && records.find((item) => item.id === where.id);
      if (!record) return { count: 0 };
      Object.assign(record, data, { updatedAt: date() }); return { count: 1 };
    },
    findFirst: async ({ where }: { where: { id: string; property: Property } }) => {
      const record = owns(where.property) && records.find((item) => item.id === where.id);
      return record ? { costCents: record.costCents, updatedAt: record.updatedAt } : null;
    },
    findFirstOrThrow: async ({ where }: { where: { id: string; property: Property } }) => {
      const record = owns(where.property) && records.find((item) => item.id === where.id);
      if (!record) throw new Error("Missing record");
      return { updatedAt: record.updatedAt };
    },
  },
  homeownerPropertyRecordCostBasis: {
    findMany: async ({ where }: { where: { recordId: { in: string[] }; record: { property: Property } } }) =>
      owns(where.record.property) ? bases.filter((entry) => where.recordId.in.includes(entry.recordId)) : [],
    create: async ({ data }: { data: Basis }) => { bases.push(data); return data; },
    deleteMany: async ({ where }: { where: { recordId: string; record: { property: Property } } }) => {
      const index = owns(where.record.property) ? bases.findIndex((entry) => entry.recordId === where.recordId) : -1;
      if (index >= 0) bases.splice(index, 1);
      return { count: index < 0 ? 0 : 1 };
    },
    updateMany: async ({ where, data }: { where: { recordId: string; recordUpdatedAt: Date; record: { property: Property } }; data: { recordUpdatedAt: Date } }) => {
      const basis = owns(where.record.property) && bases.find((entry) => entry.recordId === where.recordId && entry.recordUpdatedAt.getTime() === where.recordUpdatedAt.getTime());
      if (!basis) return { count: 0 };
      basis.recordUpdatedAt = data.recordUpdatedAt; return { count: 1 };
    },
    upsert: async ({ where, create, update }: { where: { recordId: string }; create: { basis: string; recordUpdatedAt: Date }; update: { basis: string; recordUpdatedAt: Date } }) => {
      const existing = bases.find((entry) => entry.recordId === where.recordId);
      if (existing) Object.assign(existing, update); else bases.push({ recordId: where.recordId, ...create });
      return {};
    },
  },
};
mock("@/lib/homeowner-auth", { resolveHomeownerIdentity: async () => ({ success: true, homeownerIds: [owner] }) });
mock("@/lib/prisma", { prisma: { ...tx, $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx) } });
const route = require("../app/api/homeowner/properties/[id]/records/route") as typeof import("../app/api/homeowner/properties/[id]/records/route");
const params = { params: Promise.resolve({ id: "property" }) };
const input = { kind: "renovation", title: "Kitchen", occurredOn: null, contractorName: "", costCents: 50000, notes: "" };
const request = (method: string, body?: unknown) => new Request("http://localhost", { method, ...(body ? { body: JSON.stringify(body) } : {}) });
const list = async () => (await (await route.GET(request("GET"), params)).json()).records;

async function main() {
  for (const flag of ["HOMEOWNER_PROPERTIES_ENABLED", "HOMEOWNER_PROPERTIES_DATABASE_READY", "HOMEOWNER_PROPERTY_RECORDS_ENABLED", "HOMEOWNER_PROPERTY_RECORDS_DATABASE_READY"]) process.env[flag] = "true";
  delete process.env.HOMEOWNER_PROPERTY_RECORD_COST_BASIS_ENABLED;
  delete process.env.HOMEOWNER_PROPERTY_RECORD_COST_BASIS_DATABASE_READY;
  assert.equal((await route.POST(request("POST", { ...input, costBasis: "actual" }), params)).status, 503);
  assert.equal((await route.POST(request("POST", input), params)).status, 201);
  assert.equal((await list())[0].costBasis, "unspecified");
  process.env.HOMEOWNER_PROPERTY_RECORD_COST_BASIS_ENABLED = "true";
  process.env.HOMEOWNER_PROPERTY_RECORD_COST_BASIS_DATABASE_READY = "true";
  assert.equal((await route.POST(request("POST", { ...input, costCents: null, costBasis: "actual" }), params)).status, 400);
  assert.equal((await route.POST(request("POST", { ...input, costBasis: "imaginary" }), params)).status, 400);
  owner = "other";
  assert.equal((await route.PATCH(request("PATCH", { ...input, id: "record1", costBasis: "actual" }), params)).status, 404);
  owner = "owner";
  assert.equal((await route.PATCH(request("PATCH", { ...input, id: "record1", costBasis: "estimated" }), params)).status, 200);
  assert.equal((await list())[0].costBasis, "estimated");
  records[0]!.updatedAt = date();
  assert.equal((await list())[0].costBasis, "unspecified");
  assert.equal((await route.PATCH(request("PATCH", { ...input, id: "record1", costBasis: "actual" }), params)).status, 200);
  assert.equal((await list())[0].costBasis, "actual");
  delete process.env.HOMEOWNER_PROPERTY_RECORD_COST_BASIS_ENABLED;
  assert.equal((await route.PATCH(request("PATCH", { ...input, id: "record1", notes: "Updated" }), params)).status, 200);
  process.env.HOMEOWNER_PROPERTY_RECORD_COST_BASIS_ENABLED = "true";
  assert.equal((await list())[0].costBasis, "actual");
  delete process.env.HOMEOWNER_PROPERTY_RECORD_COST_BASIS_ENABLED;
  assert.equal((await route.PATCH(request("PATCH", { ...input, id: "record1", costCents: 60000 }), params)).status, 200);
  assert.equal(bases.length, 0);
  process.env.HOMEOWNER_PROPERTY_RECORD_COST_BASIS_ENABLED = "true";
  assert.equal((await list())[0].costBasis, "unspecified");
  assert.equal((await route.POST(request("POST", { ...input, costBasis: "actual" }), params)).status, 201);
  assert.equal((await list())[1].costBasis, "actual");
  console.log("Passport cost labels require explicit input and clear on unclassified edits");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
