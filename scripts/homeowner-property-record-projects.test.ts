import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports; require.cache[filename] = module;
}
let owner = "owner";
let projectProperty = "property";
let linkedProject: string | null = null;
type Property = { id: string; homeownerId: { in: string[] } };
type Project = { id: string; homeownerId: { in: string[] }; propertyLink: { property: Property } };
const owns = (property: Property) => property.id === "property" && property.homeownerId.in.includes("owner");
const matchesProject = (project: Project) => project.id === "project" && project.homeownerId.in.includes("owner") &&
  owns(project.propertyLink.property) && projectProperty === project.propertyLink.property.id;
const record = { id: "record", propertyId: "property", title: "Work", costCents: 500, updatedAt: new Date("2026-01-01") };
const tx = {
  homeownerProperty: { findFirst: async ({ where }: { where: Property }) => owns(where) ? { id: "property" } : null },
  homeownerPropertyRecord: {
    findFirst: async ({ where }: { where: { id: string; property: Property; projectLink?: { project: Project } } }) =>
      owns(where.property) && where.id === record.id && (!where.projectLink || (linkedProject === where.projectLink.project.id && matchesProject(where.projectLink.project))) ? { id: record.id } : null,
    findMany: async ({ where }: { where: { property: Property; projectLink?: { project: Project } } }) =>
      owns(where.property) && (!where.projectLink || (linkedProject === where.projectLink.project.id && matchesProject(where.projectLink.project))) ? [record] : [],
  },
  savedProject: { findFirst: async ({ where }: { where: Project }) => matchesProject(where) ? { id: where.id } : null },
  homeownerPropertyRecordProject: {
    findMany: async ({ where }: { where: { recordId: { in: string[] }; record: { property: Property }; project: { homeownerId: { in: string[] }; propertyLink: { property: Property } } } }) =>
      linkedProject && where.recordId.in.includes(record.id) && owns(where.record.property) &&
      where.project.homeownerId.in.includes("owner") && owns(where.project.propertyLink.property) && projectProperty === "property"
        ? [{ recordId: record.id, projectId: linkedProject }] : [],
    upsert: async ({ create }: { create: { project: { connect: Project } } }) => {
      assert.ok(matchesProject(create.project.connect)); linkedProject = create.project.connect.id; return {};
    },
    deleteMany: async () => { linkedProject = null; return { count: 1 }; },
  },
};
mock("@/lib/homeowner-auth", { resolveHomeownerIdentity: async () => ({ success: true, homeownerIds: [owner] }) });
mock("@/lib/prisma", { prisma: { ...tx, $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx) } });
const link = require("../app/api/homeowner/properties/[id]/records/[recordId]/project/route") as typeof import("../app/api/homeowner/properties/[id]/records/[recordId]/project/route");
const list = require("../app/api/homeowner/properties/[id]/records/route") as typeof import("../app/api/homeowner/properties/[id]/records/route");
const linkParams = { params: Promise.resolve({ id: "property", recordId: "record" }) };
const listParams = { params: Promise.resolve({ id: "property" }) };
const put = (projectId: string | null) => new Request("http://localhost", { method: "PUT", body: JSON.stringify({ projectId }) });
const get = (projectId?: string) => new Request(`http://localhost${projectId ? `?projectId=${projectId}` : ""}`);

async function main() {
  for (const flag of ["HOMEOWNER_PROPERTIES_ENABLED", "HOMEOWNER_PROPERTIES_DATABASE_READY", "HOMEOWNER_PROPERTY_RECORDS_ENABLED", "HOMEOWNER_PROPERTY_RECORDS_DATABASE_READY"]) process.env[flag] = "true";
  delete process.env.HOMEOWNER_PROPERTY_RECORD_PROJECT_LINKS_ENABLED;
  assert.equal((await link.PUT(put("project"), linkParams)).status, 503);
  process.env.HOMEOWNER_PROPERTY_RECORD_PROJECT_LINKS_ENABLED = "true";
  process.env.HOMEOWNER_PROPERTY_RECORD_PROJECT_LINKS_DATABASE_READY = "true";
  assert.equal((await link.PUT(put("foreign"), linkParams)).status, 404);
  owner = "other";
  assert.equal((await link.PUT(put("project"), linkParams)).status, 404);
  owner = "owner";
  assert.equal((await link.PUT(put("project"), linkParams)).status, 200);
  const response = await list.GET(get("project"), listParams);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal((await response.json()).records[0].projectId, "project");
  assert.equal((await (await list.GET(get("foreign"), listParams)).json()).records.length, 0);
  projectProperty = "another";
  assert.equal((await (await list.GET(get("project"), listParams)).json()).records.length, 0);
  assert.equal((await link.PUT(put("project"), linkParams)).status, 404);
  projectProperty = "property";
  assert.equal((await link.PUT(put(null), linkParams)).status, 200);
  assert.equal((await (await list.GET(get("project"), listParams)).json()).records.length, 0);
  assert.equal((await (await list.GET(get(), listParams)).json()).records[0].projectId, null);
  console.log("Property history links stay owner-scoped and project-filtered");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
