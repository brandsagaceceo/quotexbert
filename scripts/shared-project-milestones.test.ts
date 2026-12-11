import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports; require.cache[filename] = module;
}
let actor = "homeowner";
let queries = 0;
const job = { id: "job", homeownerId: "homeowner", contractorId: "contractor", acceptedById: "contractor", status: "in_progress", updatedAt: new Date("2026-01-01T00:00:00Z"), savedProject: { id: "project", homeownerId: "homeowner" } };
const milestones = [
  { id: "shared", title: "Work", notes: "Shared notes", plannedDate: null, status: "completed", updatedAt: new Date("2026-01-02T00:00:00Z") },
  { id: "private", title: "Private", notes: "Private notes", plannedDate: null, status: "completed", updatedAt: new Date("2026-01-02T00:00:00Z") },
];
type Share = { milestoneId: string; jobId: string; jobVersion: Date; contractorId: string; homeownerConfirmedVersion: Date | null; homeownerConfirmedAt: Date | null; contractorConfirmedVersion: Date | null; contractorConfirmedAt: Date | null };
const shares: Share[] = [];
type Scope = { id: string; homeownerId: string; postedAsLead: { updatedAt: Date } };
const scoped = (scope: Scope) => scope.id === "project" && scope.homeownerId === job.homeownerId && scope.postedAsLead.updatedAt.getTime() === job.updatedAt.getTime();
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => { queries++; return { role: actor === "homeowner" ? "homeowner" : "contractor", isActive: true }; } },
  lead: { findFirst: async () => ({ ...job }) },
  savedProjectMilestone: { findFirst: async ({ where }: { where: { id: string; project: Scope } }) =>
    scoped(where.project) ? milestones.find((item) => item.id === where.id) || null : null },
  savedProjectMilestoneShare: {
    findFirst: async ({ where }: { where: { milestoneId: string; jobVersion: Date; contractorId: string; milestone: { project: Scope } } }) =>
      shares.find((share) => share.milestoneId === where.milestoneId && share.contractorId === where.contractorId && share.jobVersion.getTime() === where.jobVersion.getTime() && scoped(where.milestone.project)) || null,
    findMany: async ({ where }: { where: { jobVersion: Date; contractorId: string; milestone: { project: Scope } } }) =>
      shares.filter((share) => share.contractorId === where.contractorId && share.jobVersion.getTime() === where.jobVersion.getTime() && scoped(where.milestone.project))
        .map((share) => ({ ...share, milestone: milestones.find((item) => item.id === share.milestoneId)! })),
    upsert: async ({ where, create, update }: { where: { milestoneId: string }; create: Omit<Share, "milestoneId">; update: Omit<Share, "milestoneId"> }) => {
      const existing = shares.find((item) => item.milestoneId === where.milestoneId);
      if (existing) Object.assign(existing, update); else shares.push({ ...create, milestoneId: where.milestoneId });
      return {};
    },
    updateMany: async ({ where, data }: { where: { milestoneId: string; contractorId: string; jobVersion: Date; milestone: { updatedAt: Date; status: string; project: Scope } }; data: Partial<Share> }) => {
      const share = shares.find((item) => item.milestoneId === where.milestoneId && item.contractorId === where.contractorId && item.jobVersion.getTime() === where.jobVersion.getTime());
      const milestone = milestones.find((item) => item.id === where.milestoneId);
      if (!share || !milestone || !scoped(where.milestone.project) || milestone.status !== where.milestone.status || milestone.updatedAt.getTime() !== where.milestone.updatedAt.getTime()) return { count: 0 };
      Object.assign(share, data); return { count: 1 };
    },
    deleteMany: async ({ where }: { where: { milestoneId: string; milestone: { project: Scope } } }) => {
      const index = scoped(where.milestone.project) ? shares.findIndex((item) => item.milestoneId === where.milestoneId) : -1;
      if (index < 0) return { count: 0 }; shares.splice(index, 1); return { count: 1 };
    },
  },
} });
const route = require("../app/api/jobs/[id]/shared-milestones/route") as typeof import("../app/api/jobs/[id]/shared-milestones/route");
const params = { params: Promise.resolve({ id: "job" }) };
const request = (method: string, body?: unknown) => new Request("http://localhost", { method, ...(body ? { body: JSON.stringify(body) } : {}) });

async function main() {
  for (const key of ["SAVED_PROJECT_MILESTONES_ENABLED", "SAVED_PROJECT_MILESTONES_DATABASE_READY", "SHARED_PROJECT_MILESTONES_ENABLED", "SHARED_PROJECT_MILESTONES_DATABASE_READY"]) delete process.env[key];
  assert.equal((await route.GET(request("GET"), params)).status, 503); assert.equal(queries, 0);
  for (const key of ["SAVED_PROJECT_MILESTONES_ENABLED", "SAVED_PROJECT_MILESTONES_DATABASE_READY", "SHARED_PROJECT_MILESTONES_ENABLED", "SHARED_PROJECT_MILESTONES_DATABASE_READY"]) process.env[key] = "true";
  assert.equal((await route.POST(request("POST", { milestoneId: "shared" }), params)).status, 200);
  actor = "other";
  assert.equal((await route.GET(request("GET"), params)).status, 404);
  actor = "contractor";
  const response = await route.GET(request("GET"), params);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const data = await response.json();
  assert.equal(data.role, "contractor");
  assert.deepEqual(data.milestones.map((entry: { id: string }) => entry.id), ["shared"]);
  assert.equal((await route.POST(request("POST", { milestoneId: "private" }), params)).status, 403);
  const version = milestones[0]!.updatedAt.toISOString();
  assert.equal((await route.PATCH(request("PATCH", { milestoneId: "shared", version }), params)).status, 200);
  assert.ok(shares[0]?.contractorConfirmedAt);
  assert.equal(shares[0]?.homeownerConfirmedAt, null);
  actor = "homeowner";
  assert.equal((await route.PATCH(request("PATCH", { milestoneId: "shared", version }), params)).status, 200);
  assert.ok(shares[0]?.homeownerConfirmedAt);
  milestones[0]!.updatedAt = new Date("2026-01-02T00:00:00.001Z");
  assert.equal((await route.PATCH(request("PATCH", { milestoneId: "shared", version }), params)).status, 409);
  const changed = await (await route.GET(request("GET"), params)).json();
  assert.equal(changed.milestones[0].homeownerConfirmed, false);
  assert.equal(changed.milestones[0].contractorConfirmed, false);
  job.updatedAt = new Date("2026-01-03T00:00:00Z");
  assert.equal((await (await route.GET(request("GET"), params)).json()).milestones.length, 0);
  assert.equal((await route.POST(request("POST", { milestoneId: "shared" }), params)).status, 200);
  job.acceptedById = "other";
  actor = "contractor";
  assert.equal((await route.GET(request("GET"), params)).status, 404);
  actor = "homeowner"; job.acceptedById = "contractor";
  assert.equal((await route.DELETE(request("DELETE", { milestoneId: "shared" }), params)).status, 200);
  console.log("Explicit sharing, participant isolation and version-bound confirmations passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
