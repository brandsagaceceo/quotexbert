import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports; require.cache[filename] = module;
}
let actor = "homeowner";
let queries = 0;
let changed = false;
let savedData: object | null = null;
const job: { id: string; homeownerId: string; contractorId: string; acceptedById: string; status: string; updatedAt: Date; savedProject: { id: string; homeownerId: string } | null } =
  { id: "job", homeownerId: "homeowner", contractorId: "contractor", acceptedById: "contractor", status: "in_progress", updatedAt: new Date("2026-01-01T00:00:00Z"), savedProject: null };
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => { queries++; return { role: actor === "homeowner" ? "homeowner" : "contractor", isActive: true }; } },
  lead: { findFirst: async ({ where }: { where: { savedProject?: { is: null }; updatedAt?: Date } }) => {
    if (!where.savedProject) return { ...job };
    if (changed || job.savedProject || where.updatedAt?.getTime() !== job.updatedAt.getTime()) return null;
    return { title: "Kitchen", description: "Renovation", category: "kitchen", budget: null, city: null, province: null, zipCode: null };
  } },
  savedProject: { create: async ({ data }: { data: { homeowner: { connect: { id: string } }; postedAsLead: { connect: { id: string; homeownerId: string; savedProject: { is: null } } } } }) => {
    assert.equal(data.homeowner.connect.id, "homeowner");
    assert.equal(data.postedAsLead.connect.id, "job");
    assert.equal(data.postedAsLead.connect.homeownerId, "homeowner");
    assert.deepEqual(data.postedAsLead.connect.savedProject, { is: null });
    savedData = data; job.savedProject = { id: "project", homeownerId: "homeowner" }; return { id: "project" };
  } },
} });
const route = require("../app/api/jobs/[id]/project-timeline/route") as typeof import("../app/api/jobs/[id]/project-timeline/route");
const params = { params: Promise.resolve({ id: "job" }) };
const request = (method: string) => new Request("http://localhost", { method });

async function main() {
  for (const key of ["SAVED_PROJECT_MILESTONES_ENABLED", "SAVED_PROJECT_MILESTONES_DATABASE_READY", "JOB_PROJECT_TIMELINE_LINK_ENABLED"]) delete process.env[key];
  assert.equal((await route.GET(request("GET"), params)).status, 503);
  assert.equal(queries, 0);
  for (const key of ["SAVED_PROJECT_MILESTONES_ENABLED", "SAVED_PROJECT_MILESTONES_DATABASE_READY", "JOB_PROJECT_TIMELINE_LINK_ENABLED"]) process.env[key] = "true";
  actor = "contractor";
  assert.equal((await route.POST(request("POST"), params)).status, 403);
  actor = "other";
  assert.equal((await route.POST(request("POST"), params)).status, 404);
  actor = "homeowner";
  assert.equal((await (await route.GET(request("GET"), params)).json()).projectId, null);
  changed = true;
  assert.equal((await route.POST(request("POST"), params)).status, 409);
  changed = false;
  assert.equal((await route.POST(request("POST"), params)).status, 201);
  assert.ok(savedData && !("photos" in savedData));
  assert.equal((await (await route.GET(request("GET"), params)).json()).projectId, "project");
  assert.equal((await route.POST(request("POST"), params)).status, 200);
  job.savedProject = { id: "wrong", homeownerId: "another" };
  assert.equal((await route.GET(request("GET"), params)).status, 409);
  console.log("Job timeline linking requires homeowner approval and preserves existing projects");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
