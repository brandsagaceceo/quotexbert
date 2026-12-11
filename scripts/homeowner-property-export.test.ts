import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports; require.cache[filename] = module;
}
let owner = "owner";
let projectCount = 1;
let descriptionLength = 0;
let documentAccessDenied = false;
let propertyQueries = 0;
const updatedAt = new Date("2026-01-02T00:00:00.000Z");
type Where = { id: string; homeownerId: { in: string[] } };
const owns = (where: Where) => where.id === "property" && where.homeownerId.in.includes("owner");
const tx = {
  homeownerProperty: { findFirst: async ({ where }: { where: Where }) => {
    propertyQueries++; return owns(where) ? { id: "property", name: "Home", address: "Private", notes: "", createdAt: updatedAt, updatedAt } : null;
  } },
  savedProjectProperty: { findMany: async ({ where }: { where: { property: Where } }) => {
    assert.ok(owns(where.property));
    return Array.from({ length: projectCount }, (_, index) => ({
      project: { id: index === 0 ? "project" : `p${index}`, title: "Kitchen", description: "x".repeat(descriptionLength), category: "kitchen", status: "draft", budget: null, createdAt: updatedAt, updatedAt },
    }));
  } },
  homeownerPropertyRecord: { findMany: async ({ where }: { where: { property: Where } }) => {
    assert.ok(owns(where.property));
    return [{ id: "record", kind: "renovation", title: "Work", occurredOn: null, contractorName: "", costCents: 500, notes: "", createdAt: updatedAt, updatedAt }];
  } },
  homeownerPropertyDocument: { findMany: async ({ where }: { where: { property: Where } }) => {
    assert.ok(owns(where.property));
    return [{ id: "doc", title: "Receipt", kind: "receipt", occurredOn: null, contentType: "application/pdf", state: "active", projectId: "old-project", createdAt: updatedAt, updatedAt }];
  } },
  homeownerPropertyRecordCostBasis: { findMany: async () => [{ recordId: "record", basis: "actual", recordUpdatedAt: updatedAt }] },
  homeownerPropertyRecordProject: { findMany: async () => [{ recordId: "record", projectId: "project" }] },
};
mock("@/lib/homeowner-auth", { resolveHomeownerIdentity: async () => ({ success: true, homeownerIds: [owner] }) });
mock("@/lib/prisma", { prisma: { ...tx, $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx) } });
mock("@/lib/homeowner-property-documents", {
  arePropertyDocumentsEnabled: () => process.env.HOMEOWNER_PROPERTY_DOCUMENTS_ENABLED === "true",
  authorizePropertyDocuments: async () => documentAccessDenied ? { response: new Response("Forbidden", { status: 403 }) } : { where: {} },
});
const route = require("../app/api/homeowner/properties/[id]/export/route") as typeof import("../app/api/homeowner/properties/[id]/export/route");
const params = { params: Promise.resolve({ id: "property" }) };
const request = new Request("http://localhost");
async function main() {
  for (const flag of ["HOMEOWNER_PROPERTIES_ENABLED", "HOMEOWNER_PROPERTIES_DATABASE_READY", "HOMEOWNER_PROPERTY_RECORDS_ENABLED", "HOMEOWNER_PROPERTY_RECORDS_DATABASE_READY"]) process.env[flag] = "true";
  delete process.env.HOMEOWNER_PROPERTY_EXPORT_ENABLED;
  assert.equal((await route.GET(request, params)).status, 503);
  assert.equal(propertyQueries, 0);
  process.env.HOMEOWNER_PROPERTY_EXPORT_ENABLED = "true";
  owner = "other";
  assert.equal((await route.GET(request, params)).status, 404);
  owner = "owner";
  let response = await route.GET(request, params);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.match(response.headers.get("content-disposition") || "", /attachment/);
  let data = await response.json();
  assert.equal(data.format, "quotexbert-property-summary-v1");
  assert.equal(data.history.items[0].costBasis, "unspecified");
  assert.equal(data.history.costBasisIncluded, false);
  assert.equal(data.documents.included, false);
  assert.equal(data.documents.items, null);
  for (const flag of ["HOMEOWNER_PROPERTY_DOCUMENTS_ENABLED", "HOMEOWNER_PROPERTY_RECORD_COST_BASIS_ENABLED", "HOMEOWNER_PROPERTY_RECORD_COST_BASIS_DATABASE_READY", "HOMEOWNER_PROPERTY_RECORD_PROJECT_LINKS_ENABLED", "HOMEOWNER_PROPERTY_RECORD_PROJECT_LINKS_DATABASE_READY"]) process.env[flag] = "true";
  documentAccessDenied = true;
  assert.equal((await route.GET(request, params)).status, 403);
  documentAccessDenied = false;
  response = await route.GET(request, params); data = await response.json();
  assert.equal(data.history.items[0].costBasis, "actual");
  assert.equal(data.history.items[0].projectId, "project");
  assert.equal(data.documents.fileContentsIncluded, false);
  assert.equal(data.documents.items[0].recordedProjectId, "old-project");
  assert.equal(data.documents.items[0].currentProjectId, null);
  assert.equal(JSON.stringify(data).includes("pathname"), false);
  const overhead = Buffer.byteLength(JSON.stringify(data), "utf8");
  descriptionLength = 5 * 1024 * 1024 - overhead;
  assert.equal((await route.GET(request, params)).status, 200);
  descriptionLength++;
  assert.equal((await route.GET(request, params)).status, 413);
  descriptionLength = 0; projectCount = 1000;
  assert.equal((await route.GET(request, params)).status, 200);
  projectCount = 1001;
  assert.equal((await route.GET(request, params)).status, 413);
  console.log("Owner-only property summaries clearly identify omitted files and gated data");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
