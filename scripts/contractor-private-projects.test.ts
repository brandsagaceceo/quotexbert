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
const projects: Array<{ id: string; homeownerId: null; privateCustomerId: string; title: string; description: string; category: string; status: string }> = [];
mock("@/lib/contractor-crm/server", {
  getCrmContractor: async () => ({ contractorId: actor }),
  readCrmBody: async (request: Request) => request.json(),
});
mock("@/lib/prisma", { prisma: {
  contractorCustomer: { findFirst: async ({ where }: { where: { id: string; contractorId: string } }) =>
    where.id === "customer-1" && where.contractorId === "contractor-1" ? { id: where.id } : null },
  savedProject: {
    findMany: async ({ where, take }: { where: { homeownerId: null; privateCustomerId: string; privateCustomer: { contractorId: string } }; take: number }) => {
      assert.equal(where.homeownerId, null);
      assert.equal(where.privateCustomer.contractorId, actor);
      assert.equal(take, 101);
      return projects.filter((project) => project.privateCustomerId === where.privateCustomerId);
    },
    create: async ({ data }: { data: Omit<(typeof projects)[number], "id"> }) => {
      assert.equal(data.homeownerId, null);
      assert.equal(data.privateCustomerId, "customer-1");
      const project = { ...data, id: "project-1" };
      projects.push(project); return { id: project.id };
    },
    updateMany: async ({ where, data }: { where: { id: string; homeownerId: null; privateCustomerId: string; privateCustomer: { contractorId: string } }; data: Partial<(typeof projects)[number]> }) => {
      assert.equal(where.homeownerId, null);
      assert.equal(where.privateCustomer.contractorId, actor);
      const project = projects.find((item) => item.id === where.id && item.privateCustomerId === where.privateCustomerId);
      if (!project) return { count: 0 };
      Object.assign(project, data); return { count: 1 };
    },
  },
} });
const route = require("../app/api/contractor/customers/[id]/projects/route") as typeof import("../app/api/contractor/customers/[id]/projects/route");
const params = { params: Promise.resolve({ id: "customer-1" }) };
const input = { title: " Kitchen ", description: " Renovation ", category: " General ", status: "draft" };
const request = (method: string, body?: object) => new Request("http://localhost", { method, ...(body ? { body: JSON.stringify(body) } : {}) });

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.CONTRACTOR_CRM_ENABLED = "true";
  process.env.CONTRACTOR_CRM_DATABASE_READY = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_CRM_PREVIEW_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECTS_ENABLED = "true";
  delete process.env.CONTRACTOR_CUSTOMER_PROJECTS_DATABASE_READY;
  assert.equal((await route.GET(request("GET"), params)).status, 503);
  process.env.CONTRACTOR_CUSTOMER_PROJECTS_DATABASE_READY = "true";
  actor = "other-contractor";
  assert.equal((await route.GET(request("GET"), params)).status, 404);
  assert.equal((await route.POST(request("POST", input), params)).status, 404);
  actor = "contractor-1";
  assert.equal((await route.POST(request("POST", { ...input, status: "posted" }), params)).status, 400);
  assert.equal((await route.POST(request("POST", { ...input, title: "" }), params)).status, 400);
  assert.equal((await route.POST(request("POST", { ...input, homeownerId: "other", postedAsLeadId: "other" }), params)).status, 201);
  assert.deepEqual(projects[0], { id: "project-1", homeownerId: null, privateCustomerId: "customer-1", title: "Kitchen", description: "Renovation", category: "General", status: "draft" });
  const response = await route.GET(request("GET"), params);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal((await response.json()).projects.length, 1);
  assert.equal((await route.PATCH(request("PATCH", { ...input, projectId: "other" }), params)).status, 404);
  assert.equal((await route.PATCH(request("PATCH", { ...input, status: "posted", projectId: "project-1" }), params)).status, 400);
  assert.equal((await route.PATCH(request("PATCH", { ...input, status: "archived", projectId: "project-1" }), params)).status, 200);
  assert.equal(projects[0]?.status, "archived");
  console.log("Private project gating, ownership and publication isolation checks passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
