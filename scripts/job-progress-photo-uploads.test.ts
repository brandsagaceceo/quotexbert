import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports; require.cache[filename] = module;
}

let actor = "homeowner";
let revokeDuringUpload = false;
let writes = 0;
const job = { id: "job", homeownerId: "homeowner", contractorId: "contractor", acceptedById: "contractor", status: "in_progress", updatedAt: new Date("2026-01-01T00:00:00Z"), savedProject: { id: "project", homeownerId: "homeowner" } };
type Consent = { jobId: string; jobVersion: Date; contractorId: string };
type Doc = { id: string; state: string; contentType: string; propertyId: string; share: Consent };
let consent: Consent | null = null;
const documents: Doc[] = [];
const objects: Array<{ documentId: string; propertyId: string; state: string }> = [];
const matchesConsent = (value: Consent | null, expected: Consent) => Boolean(value && value.jobId === expected.jobId &&
  value.contractorId === expected.contractorId && value.jobVersion.getTime() === expected.jobVersion.getTime());
const tx = {
  user: { findUnique: async () => ({ role: actor === "homeowner" ? "homeowner" : "contractor", isActive: true }) },
  lead: { findFirst: async () => ({ ...job }) },
  savedProject: { findFirst: async () => ({ propertyLink: { propertyId: "property" } }) },
  jobProgressPhotoUploadConsent: {
    findFirst: async ({ where }: { where: Consent }) => matchesConsent(consent, where) ? { jobId: where.jobId } : null,
    upsert: async ({ create }: { create: { jobVersion: Date; contractorId: string; job: { connect: { id: string } } } }) => {
      assert.equal(create.job.connect.id, "job");
      consent = { jobId: "job", jobVersion: create.jobVersion, contractorId: create.contractorId }; return {};
    },
    deleteMany: async () => { consent = null; return { count: 1 }; },
  },
  homeownerPropertyDocument: {
    create: async ({ data }: { data: { id: string; contentType: string; property: { connect: { id: string } }; project: { connect: { postedAsLead: { progressPhotoUploadConsent: Consent } } }; progressShare: { create: Consent } } }) => {
      assert.ok(matchesConsent(consent, data.project.connect.postedAsLead.progressPhotoUploadConsent));
      const doc = { id: data.id, contentType: data.contentType, propertyId: data.property.connect.id, state: "pending", share: data.progressShare.create };
      documents.push(doc); return { id: doc.id };
    },
    findFirst: async ({ where }: { where: { id: string; state: string; progressShare: Consent; project: { postedAsLead: { progressPhotoUploadConsent: Consent } } } }) =>
      documents.find((doc) => doc.id === where.id && doc.state === where.state && matchesConsent(consent, where.project.postedAsLead.progressPhotoUploadConsent) && matchesConsent(doc.share, where.progressShare)) || null,
    updateMany: async ({ where, data }: { where: { id: string; state: string; progressShare: Consent; project: { postedAsLead: { progressPhotoUploadConsent: Consent } } }; data: { state: string } }) => {
      const doc = documents.find((item) => item.id === where.id && item.state === where.state && matchesConsent(consent, where.project.postedAsLead.progressPhotoUploadConsent) && matchesConsent(item.share, where.progressShare));
      if (!doc) return { count: 0 };
      doc.state = data.state; return { count: 1 };
    },
  },
  homeownerPropertyDocumentObject: {
    create: async ({ data }: { data: { documentId: string; propertyId: string } }) => { objects.push({ ...data, state: "pending" }); return {}; },
    updateMany: async ({ where, data }: { where: { documentId: string; propertyId: string; state: string }; data: { state: string } }) => {
      const object = objects.find((item) => item.documentId === where.documentId && item.propertyId === where.propertyId && item.state === where.state);
      if (!object) return { count: 0 };
      object.state = data.state; return { count: 1 };
    },
  },
  $queryRaw: async (_query: TemplateStringsArray, jobId: string, version: Date, contractorId: string) =>
    matchesConsent(consent, { jobId, jobVersion: version, contractorId }) ? [{ jobId }] : [],
};
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma: { ...tx, $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx) } });
mock("@/lib/image-optimization", { validateOriginalPhoto: async () => {} });
mock("@/lib/upload", { uploadHomeownerDocument: async (bytes: Buffer) => {
  assert.deepEqual([...bytes], [1, 2, 3]); writes++;
  if (revokeDuringUpload) consent = null;
} });
const permission = require("../app/api/jobs/[id]/progress-photos/upload-permission/route") as typeof import("../app/api/jobs/[id]/progress-photos/upload-permission/route");
const prepare = require("../app/api/jobs/[id]/progress-photos/uploads/route") as typeof import("../app/api/jobs/[id]/progress-photos/uploads/route");
const upload = require("../app/api/jobs/[id]/progress-photos/uploads/[documentId]/route") as typeof import("../app/api/jobs/[id]/progress-photos/uploads/[documentId]/route");
const params = { params: Promise.resolve({ id: "job" }) };
const json = (body: unknown) => new Request("http://localhost", { method: "POST", body: JSON.stringify(body) });
const details = { title: "Work", kind: "progress_photo", occurredOn: "2026-01-02", contentType: "image/png" };
const bytes = () => new Request("http://localhost", { method: "POST", headers: { "content-type": "image/png" }, body: new Uint8Array([1, 2, 3]) });
const uploadParams = (documentId: string) => ({ params: Promise.resolve({ id: "job", documentId }) });

async function main() {
  for (const flag of ["HOMEOWNER_PROPERTIES_ENABLED", "HOMEOWNER_PROPERTIES_DATABASE_READY", "HOMEOWNER_PROPERTY_DOCUMENTS_ENABLED", "HOMEOWNER_PROPERTY_DOCUMENTS_DATABASE_READY", "HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_ENABLED", "QUOTEXBERT_PREVIEW_ISOLATED", "HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_PREVIEW_ENABLED", "JOB_PROGRESS_PHOTOS_ENABLED", "JOB_PROGRESS_PHOTOS_DATABASE_READY", "JOB_PROGRESS_PHOTO_CONTRACTOR_UPLOADS_ENABLED"]) process.env[flag] = "true";
  actor = "contractor";
  delete process.env.JOB_PROGRESS_PHOTO_CONTRACTOR_UPLOADS_ENABLED;
  assert.equal((await prepare.POST(json(details), params)).status, 503);
  process.env.JOB_PROGRESS_PHOTO_CONTRACTOR_UPLOADS_ENABLED = "true";
  assert.equal((await prepare.POST(json(details), params)).status, 409);
  assert.equal(documents.length, 0);
  assert.equal((await permission.POST(json({}), params)).status, 403);
  actor = "homeowner";
  assert.equal((await permission.POST(json({}), params)).status, 200);
  actor = "contractor";
  assert.equal((await prepare.POST(json({ ...details, kind: "invoice" }), params)).status, 400);
  assert.equal((await prepare.POST(json({ ...details, contentType: "application/pdf" }), params)).status, 400);
  const prepared = await prepare.POST(json(details), params);
  assert.equal(prepared.status, 201);
  const documentId = (await prepared.json()).document.id;
  assert.equal((await upload.POST(bytes(), uploadParams(documentId))).status, 200);
  assert.equal(documents[0]?.state, "active");
  assert.equal(objects[0]?.state, "attached");
  assert.equal(writes, 1);
  const second = await prepare.POST(json(details), params);
  const secondId = (await second.json()).document.id;
  actor = "homeowner";
  assert.equal((await permission.DELETE(new Request("http://localhost", { method: "DELETE" }), params)).status, 200);
  actor = "contractor";
  assert.equal((await upload.POST(bytes(), uploadParams(secondId))).status, 404);
  assert.equal(writes, 1);
  actor = "homeowner"; await permission.POST(json({}), params); actor = "contractor";
  const third = await prepare.POST(json(details), params);
  const thirdId = (await third.json()).document.id;
  revokeDuringUpload = true;
  assert.equal((await upload.POST(bytes(), uploadParams(thirdId))).status, 409);
  assert.equal(documents.find((doc) => doc.id === thirdId)?.state, "uploading");
  assert.equal(objects.find((object) => object.documentId === thirdId)?.state, "pending");
  job.acceptedById = "other";
  assert.equal((await prepare.POST(json(details), params)).status, 404);
  console.log("Contractor uploads require owner consent and reuse tracked private storage");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
