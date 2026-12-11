import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports; require.cache[filename] = module;
}

type User = { id: string; clerkUserId: string | null; isActive: boolean };
type Doc = { id: string; propertyId: string; ownerId: string; state: string };
type ObjectRow = { documentId: string; propertyId: string; state: string; nextCheckAt: Date };
const users: User[] = [
  { id: "owner-db", clerkUserId: "clerk-owner", isActive: true },
  { id: "clerk-owner", clerkUserId: null, isActive: true },
  { id: "suspended", clerkUserId: "clerk-suspended", isActive: false },
];
const docs = new Map<string, Doc>();
const objects = new Map<string, ObjectRow>();
const erasures = new Map<string, { principalId: string; nextCheckAt: Date }>();
const deleted: string[] = [];
let validSignature = true;
let failQueue = false;
let event: object = { type: "user.deleted", data: { id: "clerk-owner" } };
const identity = (user: User, principal: string) => user.id === principal || user.clerkUserId === principal;
const ownerMatches = (doc: Doc, principal: string) => users.some((user) => user.id === doc.ownerId && identity(user, principal));
const tx = {
  $queryRaw: async (query: TemplateStringsArray, value: string) => {
    if (query.join("").includes("homeowner_property_document_erasures")) {
      const request = erasures.get(value); return request ? [{ nextCheckAt: request.nextCheckAt }] : [];
    }
    const object = objects.get(value); return object ? [{ ...object }] : [];
  },
  user: {
    updateMany: async ({ where }: { where: { OR: Array<{ id?: string; clerkUserId?: string }> } }) => {
      const id = where.OR[0]?.id || "";
      for (const user of users) if (identity(user, id)) user.isActive = false;
    },
  },
  homeownerPropertyDocumentErasure: {
    upsert: async ({ where, create, update }: { where: { principalId: string }; create: { principalId: string; nextCheckAt: Date }; update: { nextCheckAt: Date } }) => {
      if (failQueue) throw new Error("Database unavailable");
      const existing = erasures.get(where.principalId);
      if (existing) Object.assign(existing, update); else erasures.set(where.principalId, { ...create });
    },
    update: async ({ where, data }: { where: { principalId: string }; data: { nextCheckAt: Date } }) => {
      const item = erasures.get(where.principalId);
      if (!item) throw new Error("Missing erasure marker");
      Object.assign(item, data);
    },
  },
  homeownerPropertyDocument: {
    findFirst: async ({ where }: { where: { id: string; propertyId: string } }) => {
      const doc = docs.get(where.id); return doc?.propertyId === where.propertyId ? doc : null;
    },
    deleteMany: async ({ where }: { where: { id: string; propertyId: string; state?: string | { in: string[] }; property?: { homeowner: { OR: Array<{ id?: string }> } } } }) => {
      const doc = docs.get(where.id);
      if (!doc || doc.propertyId !== where.propertyId ||
          (where.state && !(typeof where.state === "string" ? doc.state === where.state : where.state.in.includes(doc.state))) ||
          (where.property && !ownerMatches(doc, where.property.homeowner.OR[0]?.id || ""))) return { count: 0 };
      docs.delete(where.id); return { count: 1 };
    },
  },
  homeownerPropertyDocumentObject: {
    updateMany: async ({ where, data }: { where: { documentId: string; propertyId: string; state: { in: string[] } }; data: { state: string; nextCheckAt: Date } }) => {
      const object = objects.get(where.documentId);
      if (!object || object.propertyId !== where.propertyId || !where.state.in.includes(object.state)) return { count: 0 };
      Object.assign(object, data); return { count: 1 };
    },
    create: async ({ data }: { data: ObjectRow }) => {
      if (objects.has(data.documentId)) throw new Error("Duplicate object");
      objects.set(data.documentId, { ...data });
    },
    update: async ({ where, data }: { where: { documentId: string }; data: { state?: string; nextCheckAt: Date } }) => {
      const object = objects.get(where.documentId);
      if (!object) throw new Error("Missing object");
      Object.assign(object, data);
    },
  },
};
mock("@/lib/prisma", { prisma: {
  ...tx,
  homeownerPropertyDocumentErasure: {
    ...tx.homeownerPropertyDocumentErasure,
    findMany: async ({ where }: { where: { nextCheckAt: { lte: Date } } }) => [...erasures.values()].filter((item) => item.nextCheckAt <= where.nextCheckAt.lte),
  },
  homeownerPropertyDocument: {
    ...tx.homeownerPropertyDocument,
    findMany: async ({ where }: { where: { property: { homeowner: { OR: Array<{ id?: string }> } } } }) =>
      [...docs.values()].filter((doc) => ownerMatches(doc, where.property.homeowner.OR[0]?.id || "")).slice(0, 100),
  },
  homeownerPropertyDocumentObject: {
    ...tx.homeownerPropertyDocumentObject,
    findMany: async ({ where }: { where: { nextCheckAt: { lte: Date } } }) =>
      [...objects.values()].filter((object) => object.nextCheckAt <= where.nextCheckAt.lte),
  },
  $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx),
} });
mock("@/lib/upload", { deleteHomeownerDocument: async (_property: string, id: string) => { deleted.push(id); } });
mock("next/headers", { headers: async () => new Headers({ "svix-id": "id", "svix-timestamp": "timestamp", "svix-signature": "signature" }) });
mock("svix", { Webhook: class { verify() { if (!validSignature) throw new Error("Bad signature"); return event; } } });
mock("@/lib/email", { buildEmail: () => "", sendSharedEmail: async () => undefined });
const webhook = require("../app/api/webhooks/clerk/route") as typeof import("../app/api/webhooks/clerk/route");
const cleanup = require("../lib/homeowner-property-document-reconciliation") as typeof import("../lib/homeowner-property-document-reconciliation");
const request = () => new Request("http://localhost", { method: "POST", body: JSON.stringify(event) });

async function main() {
  process.env.CLERK_WEBHOOK_SECRET = "test";
  process.env.HOMEOWNER_PROPERTY_DOCUMENTS_DATABASE_READY = "true";
  process.env.HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_ENABLED = "true";
  process.env.HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_PREVIEW_ENABLED = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.VERCEL_ENV = "preview";
  validSignature = false;
  assert.equal((await webhook.POST(request())).status, 400);
  assert.equal(erasures.size, 0);
  validSignature = true; failQueue = true;
  assert.equal((await webhook.POST(request())).status, 500);
  assert.equal(users[0]?.isActive, true);
  failQueue = false;
  assert.equal((await webhook.POST(request())).status, 200);
  assert.equal(users[0]?.isActive, false);
  assert.equal(users[1]?.isActive, false);
  assert.equal(erasures.has("clerk-owner"), true);
  assert.equal((await webhook.POST(request())).status, 200);
  assert.equal(erasures.size, 1);
  const due = new Date(Date.now() - 1000);
  docs.set("pending", { id: "pending", propertyId: "p1", ownerId: "owner-db", state: "pending" });
  docs.set("active", { id: "active", propertyId: "p1", ownerId: "owner-db", state: "active" });
  docs.set("uploading", { id: "uploading", propertyId: "p2", ownerId: "clerk-owner", state: "uploading" });
  docs.set("unregistered", { id: "unregistered", propertyId: "p1", ownerId: "owner-db", state: "active" });
  docs.set("suspended", { id: "suspended", propertyId: "p3", ownerId: "suspended", state: "active" });
  objects.set("active", { documentId: "active", propertyId: "p1", state: "attached", nextCheckAt: due });
  objects.set("uploading", { documentId: "uploading", propertyId: "p2", state: "pending", nextCheckAt: new Date(Date.now() + 3600000) });
  objects.set("suspended", { documentId: "suspended", propertyId: "p3", state: "attached", nextCheckAt: due });
  const now = new Date();
  const first = await cleanup.reconcilePropertyDocuments(now);
  assert.equal(first.erasuresChecked, 1);
  assert.equal(first.documentsRemoved, 4);
  assert.deepEqual([...docs.keys()], ["suspended"]);
  assert.deepEqual(new Set(deleted), new Set(["active", "uploading", "unregistered"]));
  assert.equal(objects.get("uploading")?.state, "deleting");
  assert.equal(objects.get("suspended")?.state, "attached");
  docs.set("late", { id: "late", propertyId: "p1", ownerId: "owner-db", state: "uploading" });
  objects.set("late", { documentId: "late", propertyId: "p1", state: "pending", nextCheckAt: new Date(now.getTime() + 7200000) });
  const retry = await cleanup.reconcilePropertyDocuments(new Date(now.getTime() + 2 * 86400000));
  assert.equal(retry.documentsRemoved, 1);
  assert.equal(docs.has("late"), false);
  assert.ok(deleted.includes("late"));
  assert.equal(erasures.has("clerk-owner"), true);
  assert.equal(docs.has("suspended"), true);
  users.push({ id: "legacy", clerkUserId: null, isActive: true });
  delete process.env.HOMEOWNER_PROPERTY_DOCUMENTS_DATABASE_READY;
  event = { type: "user.deleted", data: { id: "legacy" } };
  assert.equal((await webhook.POST(request())).status, 200);
  assert.equal(users.find((user) => user.id === "legacy")?.isActive, false);
  assert.equal(erasures.has("legacy"), false);
  console.log("Verified account deletion queues file erasure and catches late uploads without erasing suspended accounts");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
