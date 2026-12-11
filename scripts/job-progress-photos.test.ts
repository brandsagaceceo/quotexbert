import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports; require.cache[filename] = module;
}

let actor = "homeowner";
let propertyId = "property";
let uploadsRead = 0;
const job = { id: "job", homeownerId: "homeowner", contractorId: "contractor", acceptedById: "contractor", status: "in_progress", updatedAt: new Date("2026-01-01T00:00:00Z"), savedProject: { id: "project", homeownerId: "homeowner" } };
const documents = [
  { id: "photo", propertyId: "property", projectId: "project", kind: "progress_photo", contentType: "image/png", state: "active", title: "Work", occurredOn: "2026-01-02", createdAt: new Date() },
  { id: "invoice", propertyId: "property", projectId: "project", kind: "invoice", contentType: "application/pdf", state: "active", title: "Invoice", occurredOn: null, createdAt: new Date() },
  { id: "other", propertyId: "another", projectId: "project", kind: "progress_photo", contentType: "image/png", state: "active", title: "Other", occurredOn: null, createdAt: new Date() },
];
type Share = { documentId: string; jobId: string; jobVersion: Date; contractorId: string };
const shares: Share[] = [];
type DocWhere = {
  id?: string; propertyId: string; state: string; kind: { in: string[] }; contentType: { in: string[] };
  property: { homeownerId: string; homeowner: { isActive: boolean } };
  project: { id: string; homeownerId: string; postedAsLead: { updatedAt: Date }; propertyLink: { propertyId: string } };
};
const matchesDocument = (where: DocWhere, id: string) => {
  const doc = documents.find((item) => item.id === id);
  return Boolean(doc && (!where.id || where.id === id) && doc.propertyId === where.propertyId &&
    doc.projectId === where.project.id && where.project.homeownerId === job.homeownerId &&
    where.property.homeownerId === job.homeownerId && where.property.homeowner.isActive &&
    where.project.propertyLink.propertyId === propertyId && where.project.postedAsLead.updatedAt.getTime() === job.updatedAt.getTime() &&
    where.kind.in.includes(doc.kind) && where.contentType.in.includes(doc.contentType) && where.state === doc.state);
};
type ShareWhere = { documentId?: string; jobId: string; contractorId?: string; jobVersion?: Date; document: DocWhere };
const matchesShare = (where: ShareWhere, share: Share) =>
  (!where.documentId || where.documentId === share.documentId) && where.jobId === share.jobId &&
  (!where.contractorId || where.contractorId === share.contractorId) &&
  (!where.jobVersion || where.jobVersion.getTime() === share.jobVersion.getTime()) && matchesDocument(where.document, share.documentId);
const db = {
  user: { findUnique: async () => ({ role: actor === "homeowner" ? "homeowner" : "contractor", isActive: true }) },
  lead: { findFirst: async () => ({ ...job }) },
  savedProject: { findFirst: async () => ({ propertyLink: { propertyId } }) },
  jobProgressPhotoUploadConsent: { findFirst: async () => null },
  homeownerPropertyDocument: { findFirst: async ({ where }: { where: DocWhere }) => where.id && matchesDocument(where, where.id) ? { id: where.id } : null },
  jobProgressPhotoShare: {
    findFirst: async ({ where }: { where: ShareWhere }) => {
      const share = shares.find((item) => matchesShare(where, item));
      return share ? { ...share, document: documents.find((item) => item.id === share.documentId) } : null;
    },
    findMany: async ({ where }: { where: ShareWhere }) => shares.filter((item) => matchesShare(where, item))
      .map((item) => ({ document: documents.find((doc) => doc.id === item.documentId) })),
    upsert: async ({ where, create, update }: { where: { documentId: string }; create: Share; update: Share }) => {
      const existing = shares.find((item) => item.documentId === where.documentId);
      if (existing) Object.assign(existing, update); else shares.push({ ...create, documentId: where.documentId });
    },
    deleteMany: async ({ where }: { where: ShareWhere }) => {
      const index = shares.findIndex((item) => matchesShare(where, item));
      if (index < 0) return { count: 0 };
      shares.splice(index, 1); return { count: 1 };
    },
  },
};
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma: { ...db, $transaction: async (run: (tx: typeof db) => Promise<unknown>) => run(db) } });
mock("@/lib/upload", { getHomeownerDocument: async () => {
  uploadsRead++;
  return { stream: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([1, 2])); controller.close(); } }), blob: { contentType: "image/png" } };
} });
const route = require("../app/api/jobs/[id]/progress-photos/route") as typeof import("../app/api/jobs/[id]/progress-photos/route");
const image = require("../app/api/jobs/[id]/progress-photos/[documentId]/route") as typeof import("../app/api/jobs/[id]/progress-photos/[documentId]/route");
const params = { params: Promise.resolve({ id: "job" }) };
const imageParams = { params: Promise.resolve({ id: "job", documentId: "photo" }) };
const request = (method: string, body?: unknown) => new Request("http://localhost", { method, ...(body ? { body: JSON.stringify(body) } : {}) });

async function main() {
  const flags = ["HOMEOWNER_PROPERTIES_ENABLED", "HOMEOWNER_PROPERTIES_DATABASE_READY", "HOMEOWNER_PROPERTY_DOCUMENTS_ENABLED", "HOMEOWNER_PROPERTY_DOCUMENTS_DATABASE_READY", "JOB_PROGRESS_PHOTOS_ENABLED", "JOB_PROGRESS_PHOTOS_DATABASE_READY"];
  for (const flag of flags) delete process.env[flag];
  assert.equal((await route.GET(request("GET"), params)).status, 503);
  for (const flag of flags) process.env[flag] = "true";
  assert.equal((await route.POST(request("POST", { documentId: "invoice" }), params)).status, 404);
  assert.equal((await route.POST(request("POST", { documentId: "other" }), params)).status, 404);
  assert.equal((await route.POST(request("POST", { documentId: "photo" }), params)).status, 200);
  actor = "contractor";
  const list = await route.GET(request("GET"), params);
  assert.equal(list.headers.get("cache-control"), "private, no-store");
  assert.deepEqual((await list.json()).photos.map((photo: { id: string }) => photo.id), ["photo"]);
  assert.equal((await route.POST(request("POST", { documentId: "photo" }), params)).status, 403);
  const downloaded = await image.GET(request("GET"), imageParams);
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.headers.get("content-disposition"), "attachment");
  assert.deepEqual([...new Uint8Array(await downloaded.arrayBuffer())], [1, 2]);
  job.updatedAt = new Date("2026-01-03T00:00:00Z");
  assert.equal((await image.GET(request("GET"), imageParams)).status, 404);
  assert.equal(uploadsRead, 1);
  actor = "homeowner"; job.status = "completed";
  assert.equal((await route.POST(request("POST", { documentId: "photo" }), params)).status, 200);
  job.status = "in_progress";
  propertyId = "another";
  actor = "contractor";
  assert.equal((await image.GET(request("GET"), imageParams)).status, 404);
  propertyId = "property"; job.acceptedById = "another-contractor";
  assert.equal((await image.GET(request("GET"), imageParams)).status, 404);
  job.acceptedById = "contractor"; actor = "homeowner";
  assert.equal((await route.DELETE(request("DELETE", { documentId: "photo" }), params)).status, 200);
  actor = "contractor";
  assert.equal((await image.GET(request("GET"), imageParams)).status, 404);
  console.log("Explicit photo sharing, participant isolation, version and property checks passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
