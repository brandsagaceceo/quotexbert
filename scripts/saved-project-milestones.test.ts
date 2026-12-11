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

let homeownerIds = ["owner"];
let contractorId = "contractor";
let contractorAuthenticated = true;
let databaseCalls = 0;
let milestoneVersion = new Date("2100-01-01T00:00:00.000Z");
const records: Array<{ id: string; projectId: string; title: string; notes: string; plannedDate: string | null; status: string }> = [];
type ProjectScope = { id: string; homeownerId: { in: string[] } | null; privateCustomer?: { contractorId: string } };
const owns = (project: ProjectScope) =>
  project.homeownerId === null
    ? project.id === "private-project" && project.privateCustomer?.contractorId === "contractor"
    : project.id === "project" && project.homeownerId.in.includes("owner");
mock("@/lib/homeowner-auth", { resolveHomeownerIdentity: async () => ({ success: true, homeownerIds, user: { dbUserId: homeownerIds[0] } }) });
mock("@/lib/contractor-crm/server", { getCrmContractor: async () => contractorAuthenticated ? { contractorId } : { response: new Response("Forbidden", { status: 403 }) } });
mock("@/lib/prisma", { prisma: {
  savedProject: { findFirst: async ({ where }: { where: Parameters<typeof owns>[0] }) => {
    databaseCalls++; return owns(where) ? { id: where.id } : null;
  } },
  savedProjectMilestone: {
    create: async ({ data }: { data: { project: { connect: Parameters<typeof owns>[0] }; title: string; notes: string; plannedDate: string | null; status: string } }) => {
      assert.equal(owns(data.project.connect), true);
      const { project: _project, ...fields } = data;
      const record = { id: "milestone", projectId: data.project.connect.id, ...fields };
      records.push(record); return record;
    },
    findMany: async ({ where }: { where: { project: Parameters<typeof owns>[0] } }) => owns(where.project) ? records.filter((item) => item.projectId === where.project.id) : [],
    findFirst: async ({ where }: { where: { id: string; project: Parameters<typeof owns>[0] } }) =>
      owns(where.project) && records.some((item) => item.id === where.id && item.projectId === where.project.id) ? { id: where.id, updatedAt: milestoneVersion } : null,
    updateMany: async ({ where, data }: { where: { id: string; project: Parameters<typeof owns>[0]; updatedAt: Date }; data: Partial<(typeof records)[number]> & { updatedAt: Date } }) => {
      const record = owns(where.project) && records.find((item) => item.id === where.id && item.projectId === where.project.id);
      if (!record) return { count: 0 };
      assert.equal(where.updatedAt.getTime(), milestoneVersion.getTime());
      assert.ok(data.updatedAt.getTime() > milestoneVersion.getTime());
      milestoneVersion = data.updatedAt;
      const { updatedAt: _updatedAt, ...fields } = data;
      Object.assign(record, fields); return { count: 1 };
    },
    deleteMany: async ({ where }: { where: { id: string; project: Parameters<typeof owns>[0] } }) => {
      const index = owns(where.project) ? records.findIndex((item) => item.id === where.id && item.projectId === where.project.id) : -1;
      if (index < 0) return { count: 0 };
      records.splice(index, 1); return { count: 1 };
    },
  },
} });
const route = require("../app/api/saved-projects/[id]/milestones/route") as typeof import("../app/api/saved-projects/[id]/milestones/route");
const params = { params: Promise.resolve({ id: "project" }) };
const input = { title: " Kitchen rough-in ", notes: " Check plumbing ", plannedDate: "2027-02-28", status: "planned" };
const request = (method: string, body?: unknown, query = "") =>
  new Request(`http://localhost/timeline${query}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

async function main() {
  delete process.env.SAVED_PROJECT_MILESTONES_ENABLED;
  delete process.env.SAVED_PROJECT_MILESTONES_DATABASE_READY;
  assert.equal((await route.GET(request("GET"), params)).status, 503);
  assert.equal(databaseCalls, 0);
  process.env.SAVED_PROJECT_MILESTONES_ENABLED = "true";
  assert.equal((await route.GET(request("GET"), params)).status, 503);
  process.env.SAVED_PROJECT_MILESTONES_DATABASE_READY = "true";
  homeownerIds = ["other"];
  assert.equal((await route.POST(request("POST", input), params)).status, 404);
  assert.equal((await route.GET(request("GET"), params)).status, 404);
  homeownerIds = ["owner"];
  assert.equal((await route.POST(request("POST", { ...input, plannedDate: "2027-02-30" }), params)).status, 400);
  assert.equal((await route.POST(request("POST", { ...input, title: "" }), params)).status, 400);
  assert.equal((await route.POST(request("POST", { ...input, status: "approved" }), params)).status, 400);
  assert.equal((await route.POST(request("POST", { ...input, projectId: "other", homeownerId: "other" }), params)).status, 201);
  assert.deepEqual(records[0], { id: "milestone", projectId: "project", title: "Kitchen rough-in", notes: "Check plumbing", plannedDate: "2027-02-28", status: "planned" });
  const result = await route.GET(request("GET"), params);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.equal((await result.json()).milestones.length, 1);
  assert.equal((await route.GET(request("GET", undefined, "?cursor=other"), params)).status, 400);
  assert.equal((await route.PATCH(request("PATCH", { ...input, id: "other" }), params)).status, 404);
  assert.equal((await route.PATCH(request("PATCH", { ...input, id: "milestone", status: "completed" }), params)).status, 200);
  assert.equal(milestoneVersion.toISOString(), "2100-01-01T00:00:00.001Z");
  assert.equal(records[0]?.status, "completed");
  homeownerIds = ["other"];
  assert.equal((await route.DELETE(request("DELETE", { id: "milestone" }), params)).status, 404);
  homeownerIds = ["owner"];
  assert.equal((await route.DELETE(request("DELETE", { id: "milestone" }), params)).status, 200);
  assert.equal(records.length, 0);
  const privateParams = { params: Promise.resolve({ id: "private-project" }) };
  assert.equal((await route.GET(request("GET", undefined, "?scope=contractor"), privateParams)).status, 503);
  for (const key of ["CONTRACTOR_CRM_ENABLED", "CONTRACTOR_CRM_DATABASE_READY", "CONTRACTOR_CUSTOMER_PROJECTS_ENABLED", "CONTRACTOR_CUSTOMER_PROJECTS_DATABASE_READY", "CONTRACTOR_CUSTOMER_PROJECT_MILESTONES_ENABLED"]) process.env[key] = "true";
  process.env.VERCEL_ENV = "production";
  contractorAuthenticated = false;
  assert.equal((await route.GET(request("GET", undefined, "?scope=contractor"), privateParams)).status, 403);
  contractorAuthenticated = true;
  contractorId = "other";
  assert.equal((await route.POST(request("POST", input, "?scope=contractor"), privateParams)).status, 404);
  contractorId = "contractor";
  assert.equal((await route.POST(request("POST", input, "?scope=contractor"), params)).status, 404);
  assert.equal((await route.POST(request("POST", input, "?scope=contractor"), privateParams)).status, 201);
  assert.equal((await route.GET(request("GET"), privateParams)).status, 404);
  assert.equal((await route.GET(request("GET", undefined, "?scope=contractor"), privateParams)).status, 200);
  assert.equal((await route.PATCH(request("PATCH", { ...input, id: "milestone", status: "completed" }, "?scope=contractor"), privateParams)).status, 200);
  contractorId = "other";
  assert.equal((await route.DELETE(request("DELETE", { id: "milestone" }, "?scope=contractor"), privateParams)).status, 404);
  contractorId = "contractor";
  assert.equal((await route.DELETE(request("DELETE", { id: "milestone" }, "?scope=contractor"), privateParams)).status, 200);
  assert.equal((await route.GET(request("GET", undefined, "?scope=invalid"), privateParams)).status, 400);
  console.log("Private project milestone gates, ownership, validation and lifecycle passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
