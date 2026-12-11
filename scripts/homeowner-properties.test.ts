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

let actor = "owner";
let queries = 0;
let revokedShares = 0;
let revokedUploadConsents = 0;
let revokedHistoryLinks = 0;
const properties: Array<{ id: string; homeownerId: string; name: string; address: string; notes: string }> = [
  { id: "foreign-property", homeownerId: "other", name: "Other", address: "", notes: "" },
];
const projects = [{ id: "project", homeownerId: "owner" }, { id: "foreign-project", homeownerId: "other" }];
const links: Array<{ projectId: string; propertyId: string }> = [];
type OwnerWhere = { id: string; homeownerId: { in: string[] } };
const findOwned = <T extends { id: string; homeownerId: string }>(items: T[], where: OwnerWhere) =>
  items.find((item) => item.id === where.id && where.homeownerId.in.includes(item.homeownerId));
const transactionClient = {
  savedProject: { findFirst: async ({ where }: { where: OwnerWhere }) => {
    const project = findOwned(projects, where);
    return project ? { ...project, propertyLink: links.find((link) => link.projectId === project.id) || null } : null;
  } },
  jobProgressPhotoShare: { deleteMany: async () => { revokedShares++; return { count: 1 }; } },
  jobProgressPhotoUploadConsent: { deleteMany: async () => { revokedUploadConsents++; return { count: 1 }; } },
  homeownerPropertyRecordProject: { deleteMany: async () => { revokedHistoryLinks++; return { count: 1 }; } },
  homeownerProperty: {
    findMany: async ({ where }: { where: { homeownerId: { in: string[] } } }) => {
      queries++;
      return properties.filter((property) => where.homeownerId.in.includes(property.homeownerId)).map((property) => ({
        ...property,
        projects: links.filter((link) => link.propertyId === property.id && projects.some((project) =>
          project.id === link.projectId && where.homeownerId.in.includes(project.homeownerId))),
      }));
    },
    findFirst: async ({ where }: { where: OwnerWhere }) => findOwned(properties, where) || null,
    create: async ({ data }: { data: Omit<(typeof properties)[number], "id"> }) => {
      const property = { id: "property", ...data };
      properties.push(property); return property;
    },
    updateMany: async ({ where, data }: { where: OwnerWhere; data: Partial<(typeof properties)[number]> }) => {
      const property = findOwned(properties, where);
      if (!property) return { count: 0 };
      Object.assign(property, data); return { count: 1 };
    },
    deleteMany: async ({ where }: { where: OwnerWhere }) => {
      const property = findOwned(properties, where);
      if (!property) return { count: 0 };
      properties.splice(properties.indexOf(property), 1);
      for (let i = links.length - 1; i >= 0; i--) if (links[i]?.propertyId === property.id) links.splice(i, 1);
      return { count: 1 };
    },
  },
  savedProjectProperty: {
    updateMany: async ({ where, data }: { where: { project: OwnerWhere; property: { homeownerId: { in: string[] } } }; data: { propertyId: string } }) => {
      const link = links.find((item) => item.projectId === where.project.id &&
        !!findOwned(projects, where.project) &&
        properties.some((property) => property.id === item.propertyId && where.property.homeownerId.in.includes(property.homeownerId)));
      if (!link) return { count: 0 };
      link.propertyId = data.propertyId; return { count: 1 };
    },
    create: async ({ data }: { data: { project: { connect: OwnerWhere }; property: { connect: OwnerWhere } } }) => {
      assert.ok(findOwned(projects, data.project.connect));
      assert.ok(findOwned(properties, data.property.connect));
      links.push({ projectId: data.project.connect.id, propertyId: data.property.connect.id }); return {};
    },
    deleteMany: async ({ where }: { where: { project: OwnerWhere; property: { homeownerId: { in: string[] } } } }) => {
      const index = links.findIndex((link) => link.projectId === where.project.id && !!findOwned(projects, where.project) &&
        properties.some((property) => property.id === link.propertyId && where.property.homeownerId.in.includes(property.homeownerId)));
      if (index < 0) return { count: 0 };
      links.splice(index, 1); return { count: 1 };
    },
  },
};
const prisma = { ...transactionClient, $transaction: async (operation: (tx: typeof transactionClient) => Promise<unknown>) => operation(transactionClient) };
mock("@/lib/homeowner-auth", { resolveHomeownerIdentity: async () => ({ success: true, homeownerIds: [actor], user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma });
const route = require("../app/api/homeowner/properties/route") as typeof import("../app/api/homeowner/properties/route");
const request = (method: string, body: unknown) => new Request("http://localhost", { method, body: JSON.stringify(body) });

async function main() {
  delete process.env.HOMEOWNER_PROPERTIES_ENABLED;
  delete process.env.HOMEOWNER_PROPERTIES_DATABASE_READY;
  assert.equal((await route.GET()).status, 503);
  assert.equal(queries, 0);
  process.env.HOMEOWNER_PROPERTIES_ENABLED = "true";
  assert.equal((await route.GET()).status, 503);
  process.env.HOMEOWNER_PROPERTIES_DATABASE_READY = "true";
  assert.equal((await route.POST(request("POST", { name: "", address: "", notes: "" }))).status, 400);
  assert.equal((await route.POST(request("POST", { name: " Home ", address: " Address ", notes: "", homeownerId: "other" }))).status, 201);
  assert.equal(properties[1]?.homeownerId, "owner");
  assert.equal((await route.PATCH(request("PATCH", { action: "assign", projectId: "project", propertyId: "foreign-property" }))).status, 404);
  assert.equal((await route.PATCH(request("PATCH", { action: "assign", projectId: "foreign-project", propertyId: "property" }))).status, 404);
  assert.equal((await route.PATCH(request("PATCH", { action: "assign", projectId: "project", propertyId: "property" }))).status, 200);
  process.env.JOB_PROGRESS_PHOTOS_DATABASE_READY = "true";
  process.env.HOMEOWNER_PROPERTY_RECORD_PROJECT_LINKS_DATABASE_READY = "true";
  assert.equal((await route.PATCH(request("PATCH", { action: "assign", projectId: "project", propertyId: "property" }))).status, 200);
  assert.equal((await route.PATCH(request("PATCH", { action: "assign", projectId: "project", propertyId: "foreign-property" }))).status, 404);
  assert.equal(revokedShares, 0);
  assert.equal(revokedUploadConsents, 0);
  assert.equal(revokedHistoryLinks, 0);
  assert.equal((await route.PATCH(request("PATCH", { action: "edit", id: "foreign-property", name: "Changed", address: "", notes: "" }))).status, 404);
  assert.equal((await route.PATCH(request("PATCH", { action: "edit", id: "property", name: "Renamed", address: "", notes: "" }))).status, 200);
  assert.equal(properties[1]?.name, "Renamed");
  assert.equal((await route.PATCH(request("PATCH", { action: "assign", projectId: "project", propertyId: null }))).status, 200);
  assert.equal(revokedShares, 1);
  assert.equal(revokedUploadConsents, 1);
  assert.equal(revokedHistoryLinks, 1);
  assert.equal(links.length, 0);
  assert.equal((await route.PATCH(request("PATCH", { action: "assign", projectId: "project", propertyId: "property" }))).status, 200);
  const response = await route.GET();
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const data = await response.json();
  assert.equal(data.properties.length, 1);
  assert.equal(data.properties[0].projects[0].projectId, "project");
  actor = "other";
  assert.equal((await route.DELETE(request("DELETE", { id: "property" }))).status, 404);
  assert.equal((await route.PATCH(request("PATCH", { action: "assign", projectId: "project", propertyId: null }))).status, 404);
  actor = "owner";
  assert.equal((await route.DELETE(request("DELETE", { id: "property" }))).status, 200);
  assert.equal(links.length, 0);
  assert.ok(projects.some((project) => project.id === "project"));
  console.log("Property gates, ownership, assignment and non-destructive deletion passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
