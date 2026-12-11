import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports;
  require.cache[filename] = module;
}
type PropertyWhere = { id: string; homeownerId: { in: string[] }; homeowner?: { isActive: boolean } };
type Where = { id: string; property: PropertyWhere; state?: string | { in: string[] }; projectId?: string };
type Document = { id: string; propertyId: string; projectId: string | null; title: string; kind: string; occurredOn: string | null; contentType: string; state: string; createdAt: Date };
const documents = new Map<string, Document>();
const objects = new Map<string, Buffer>();
const registry = new Map<string, { documentId: string; propertyId: string; state: string; nextCheckAt: Date }>();
let owner = "owner";
let queries = 0;
let failUpload = false;
const owns = (where: PropertyWhere) => where.id === "property" && where.homeownerId.in.includes("owner");
const match = (where: Where) => {
  const doc = documents.get(where.id);
  return doc && owns(where.property) && (!where.state || (typeof where.state === "string" ? doc.state === where.state : where.state.in.includes(doc.state))) &&
    (!where.projectId || doc.projectId === where.projectId && where.projectId === "project") ? doc : undefined;
};
let deletedAccount = false;
let ownerActive = true;
mock("@/lib/homeowner-auth", { resolveHomeownerIdentity: async () => ({ success: true, homeownerIds: [owner], user: { clerkUserId: owner } }) });
const db = {
  homeownerProperty: { findFirst: async ({ where }: { where: PropertyWhere }) => { queries++; return where.homeowner?.isActive === true && ownerActive && owns(where) ? { id: "property" } : null; } },
  homeownerPropertyDocumentErasure: { findUnique: async () => deletedAccount ? { principalId: owner } : null },
  homeownerPropertyDocument: {
    findFirst: async ({ where }: { where: Where }) => match(where) || null,
    findMany: async ({ where }: { where: { property: PropertyWhere; projectId?: string } }) =>
      owns(where.property) ? [...documents.values()].filter((doc) => !where.projectId || doc.projectId === where.projectId && where.projectId === "project") : [],
    create: async ({ data }: { data: Omit<Document, "propertyId" | "projectId" | "state" | "createdAt"> & { property: { connect: PropertyWhere }; project?: { connect: { id: string; homeownerId: { in: string[] }; propertyLink: { property: PropertyWhere } } } } }) => {
      assert.equal(owns(data.property.connect), true);
      if (data.project && (data.project.connect.id !== "project" ||
          !data.project.connect.homeownerId.in.includes("owner") || !owns(data.project.connect.propertyLink.property)))
        throw new Prisma.PrismaClientKnownRequestError("Project not found", { code: "P2025", clientVersion: "test" });
      const { property: _property, project, ...fields } = data;
      const document = { ...fields, propertyId: "property", projectId: project?.connect.id || null, state: "pending", createdAt: new Date() };
      documents.set(document.id, document); return { id: document.id };
    },
    updateMany: async ({ where, data }: { where: Where; data: { state: string } }) => {
      const doc = match(where);
      if (!doc) return { count: 0 };
      doc.state = data.state; return { count: 1 };
    },
    deleteMany: async ({ where }: { where: Where }) => {
      if (!match(where)) return { count: 0 };
      documents.delete(where.id); return { count: 1 };
    },
  },
  homeownerPropertyDocumentObject: {
    create: async ({ data }: { data: { documentId: string; propertyId: string; nextCheckAt: Date } }) => {
      if (registry.has(data.documentId)) throw new Prisma.PrismaClientKnownRequestError("Duplicate", { code: "P2002", clientVersion: "test" });
      registry.set(data.documentId, { ...data, state: "pending" });
    },
    updateMany: async ({ where, data }: { where: { documentId: string; propertyId: string; state: string | { in: string[] } }; data: { state: string; nextCheckAt: Date } }) => {
      const object = registry.get(where.documentId);
      if (!object || object.propertyId !== where.propertyId || !(typeof where.state === "string" ? object.state === where.state : where.state.in.includes(object.state))) return { count: 0 };
      Object.assign(object, data); return { count: 1 };
    },
  },
};
mock("@/lib/prisma", { prisma: { ...db, $transaction: async (run: (tx: typeof db) => Promise<unknown>) => run(db) } });
mock("@/lib/upload", {
  uploadHomeownerDocument: async (bytes: Buffer, _property: string, id: string) => {
    objects.set(id, bytes);
    if (failUpload) throw new Error("uncertain upload");
  },
  getHomeownerDocument: async (_property: string, id: string) => {
    const bytes = objects.get(id);
    return bytes ? { stream: new Blob([new Uint8Array(bytes)]).stream(), blob: { contentType: "application/pdf" } } : null;
  },
  deleteHomeownerDocument: async (_property: string, id: string) => { objects.delete(id); },
});
const collection = require("../app/api/homeowner/properties/[id]/documents/route") as typeof import("../app/api/homeowner/properties/[id]/documents/route");
const item = require("../app/api/homeowner/properties/[id]/documents/[documentId]/route") as typeof import("../app/api/homeowner/properties/[id]/documents/[documentId]/route");
const collectionParams = { params: Promise.resolve({ id: "property" }) };
const params = (documentId: string) => ({ params: Promise.resolve({ id: "property", documentId }) });
const metadata = { title: " Kitchen invoice ", kind: "invoice", occurredOn: "2026-02-28", contentType: "application/pdf" };
const json = (body: object) => new Request("http://localhost", { method: "POST", body: JSON.stringify(body) });
const upload = (body = "%PDF-1.7\nexample", type = "application/pdf") => new Request("http://localhost", { method: "POST", headers: { "content-type": type }, body });
const get = () => new Request("http://localhost");
const remove = () => new Request("http://localhost", { method: "DELETE" });

async function create() {
  const response = await collection.POST(json(metadata), collectionParams);
  assert.equal(response.status, 201);
  return (await response.json()).document.id as string;
}

async function main() {
  const flags = ["HOMEOWNER_PROPERTIES_ENABLED", "HOMEOWNER_PROPERTIES_DATABASE_READY", "HOMEOWNER_PROPERTY_DOCUMENTS_ENABLED", "HOMEOWNER_PROPERTY_DOCUMENTS_DATABASE_READY"];
  for (const flag of flags) delete process.env[flag];
  assert.equal((await collection.GET(get(), collectionParams)).status, 503);
  assert.equal(queries, 0);
  for (const flag of flags) process.env[flag] = "true";
  deletedAccount = true;
  assert.equal((await collection.GET(get(), collectionParams)).status, 403);
  deletedAccount = false;
  ownerActive = false;
  assert.equal((await collection.GET(get(), collectionParams)).status, 404);
  ownerActive = true;
  owner = "other";
  assert.equal((await collection.POST(json(metadata), collectionParams)).status, 404);
  owner = "owner";
  assert.equal((await collection.POST(json({ ...metadata, occurredOn: "2026-02-30" }), collectionParams)).status, 400);
  assert.equal((await collection.POST(json({ ...metadata, kind: "after_photo" }), collectionParams)).status, 400);
  assert.equal((await collection.POST(json({ ...metadata, contentType: "text/html" }), collectionParams)).status, 400);
  assert.equal((await collection.POST(json({ ...metadata, projectId: "another-project" }), collectionParams)).status, 404);
  const linkedResponse = await collection.POST(json({ ...metadata, projectId: "project" }), collectionParams);
  assert.equal(linkedResponse.status, 201);
  const linkedId = (await linkedResponse.json()).document.id as string;
  assert.equal(documents.get(linkedId)?.projectId, "project");
  const projectFiles = await collection.GET(new Request("http://localhost?projectId=project"), collectionParams);
  assert.equal((await projectFiles.json()).documents.length, 1);
  const otherFiles = await collection.GET(new Request("http://localhost?projectId=another-project"), collectionParams);
  assert.equal((await otherFiles.json()).documents.length, 0);
  assert.equal((await collection.GET(new Request(`http://localhost?projectId=another-project&cursor=${linkedId}`), collectionParams)).status, 400);
  assert.equal((await item.DELETE(remove(), params(linkedId))).status, 200);
  const id = await create();
  assert.equal((await item.POST(upload(), params(id))).status, 503);
  process.env.VERCEL_ENV = "preview";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_ENABLED = "true";
  process.env.HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_PREVIEW_ENABLED = "true";
  assert.equal((await item.POST(upload("not a PDF"), params(id))).status, 400);
  assert.equal((await item.POST(upload(undefined, "image/png"), params(id))).status, 400);
  assert.equal((await item.POST(new Request("http://localhost", { method: "POST", headers: { "content-type": "application/pdf", "content-length": "5242881" }, body: "%PDF-1.7" }), params(id))).status, 400);
  assert.equal(documents.get(id)?.state, "pending");
  assert.equal((await item.POST(upload(), params(id))).status, 200);
  assert.equal((await item.POST(upload(), params(id))).status, 409);
  owner = "other";
  assert.equal((await item.GET(get(), params(id))).status, 404);
  assert.equal((await item.DELETE(remove(), params(id))).status, 404);
  owner = "owner";
  const download = await item.GET(get(), params(id));
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("cache-control"), "private, no-store");
  assert.match(download.headers.get("content-disposition") || "", /^attachment/);
  assert.equal(await download.text(), "%PDF-1.7\nexample");
  const removed = await item.DELETE(remove(), params(id));
  assert.equal(removed.status, 200);
  assert.equal((await removed.json()).cleanupQueued, true);
  assert.equal(documents.has(id), false);
  assert.equal(registry.get(id)?.state, "deleting");
  assert.equal(objects.has(id), true);
  const pending = await create();
  assert.equal((await item.DELETE(remove(), params(pending))).status, 200);
  const uncertain = await create();
  failUpload = true;
  assert.equal((await item.POST(upload(), params(uncertain))).status, 500);
  assert.equal(documents.get(uncertain)?.state, "uploading");
  assert.equal((await item.GET(get(), params(uncertain))).status, 404);
  assert.equal((await item.DELETE(remove(), params(uncertain))).status, 200);
  assert.equal(registry.get(uncertain)?.state, "deleting");
  assert.equal(objects.has(uncertain), true);
  console.log("Property document gates, owner isolation, validation and storage lifecycle passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
