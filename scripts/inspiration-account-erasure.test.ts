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

const users = [
  { id: "owner", clerkUserId: "clerk-owner", isActive: true },
  { id: "other", clerkUserId: "clerk-other", isActive: true },
];
const posts = [
  { id: "post", authorId: "owner", status: "published", publishedAt: new Date(), scheduledFor: new Date() },
  { id: "other-post", authorId: "other", status: "published", publishedAt: new Date(), scheduledFor: new Date() },
];
const images = [
  { id: "one", postId: "post", imagePath: "inspiration-submissions/owner/one.webp" },
  { id: "two", postId: "post", imagePath: "inspiration-submissions/owner/two.webp" },
  { id: "other", postId: "other-post", imagePath: "inspiration-submissions/other/one.webp" },
];
const deleted: string[] = [];
let failPath = "inspiration-submissions/owner/two.webp";
let queued = false;
let lockCount = 0;
const registered = [{ ownerId: "owner", state: "pending" }, { ownerId: "other", state: "attached" }];
const tx = {
  $executeRaw: async () => { lockCount++; },
  user: {
    findMany: async ({ where }: { where: { OR: { id?: string; clerkUserId?: string }[] } }) =>
      users.filter((user) => user.id === where.OR[0]?.id || user.clerkUserId === where.OR[1]?.clerkUserId),
    updateMany: async ({ where }: { where: { OR: { id?: string; clerkUserId?: string }[] } }) => {
      for (const user of users) {
        if (user.id === where.OR[0]?.id || user.clerkUserId === where.OR[1]?.clerkUserId) user.isActive = false;
      }
    },
  },
  inspirationPost: {
    updateMany: async ({ where, data }: { where: { authorId: { in: string[] } }; data: { status: string; publishedAt: null; scheduledFor: null } }) => {
      for (const post of posts) {
        if (where.authorId.in.includes(post.authorId) && images.some((image) => image.postId === post.id)) Object.assign(post, data);
      }
    },
  },
  homeownerPropertyDocumentErasure: { upsert: async () => { queued = true; } },
  inspirationImageObject: {
    updateMany: async ({ where }: { where: { ownerId: { in: string[] } } }) => {
      for (const object of registered) if (where.ownerId.in.includes(object.ownerId)) object.state = "deleting";
    },
  },
};
mock("@/lib/prisma", {
  prisma: {
    ...tx,
    $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx),
    inspirationPostImage: {
      findMany: async ({ where }: { where: { post: { authorId: { in: string[] } } } }) =>
        images.filter((image) => posts.some((post) => post.id === image.postId && where.post.authorId.in.includes(post.authorId)))
          .map((image) => ({ ...image, post: { authorId: posts.find((post) => post.id === image.postId)?.authorId } })),
      deleteMany: async ({ where }: { where: { id: string; imagePath: string } }) => {
        const index = images.findIndex((image) => image.id === where.id && image.imagePath === where.imagePath);
        if (index >= 0) images.splice(index, 1);
      },
    },
  },
});
mock("@/lib/inspiration/media", {
  deleteInspirationImage: async (path: string) => {
    assert.equal(posts[0]?.status, "hidden", "revoke visibility before deleting storage");
    if (path === failPath) throw new Error("storage unavailable");
    deleted.push(path);
  },
});
const { deactivateDeletedAccount } = require("../lib/homeowner-property-document-erasure") as typeof import("../lib/homeowner-property-document-erasure");

async function main() {
  process.env.INSPIRATION_GALLERY_DATABASE_READY = "true";
  process.env.HOMEOWNER_PROPERTY_DOCUMENTS_DATABASE_READY = "true";
  await assert.rejects(deactivateDeletedAccount("clerk-owner"), /storage unavailable/);
  assert.equal(queued, true);
  assert.equal(users[0]?.isActive, false);
  assert.equal(users[1]?.isActive, true);
  assert.equal(posts[0]?.publishedAt, null);
  assert.equal(posts[0]?.scheduledFor, null);
  assert.equal(posts[1]?.status, "published");
  assert.deepEqual(images.map((image) => image.id), ["two", "other"]);
  failPath = "";
  await deactivateDeletedAccount("clerk-owner");
  await deactivateDeletedAccount("clerk-owner");
  assert.deepEqual(deleted, ["inspiration-submissions/owner/one.webp", "inspiration-submissions/owner/two.webp"]);
  assert.deepEqual(images.map((image) => image.id), ["other"]);
  assert.equal(lockCount, 3);
  images.push({ id: "wrong-owner", postId: "post", imagePath: "inspiration-submissions/other/protected.webp" });
  await assert.rejects(deactivateDeletedAccount("clerk-owner"), /INSPIRATION_IMAGE_OWNER_MISMATCH/);
  assert.equal(images.some((image) => image.id === "wrong-owner"), true);
  process.env.INSPIRATION_IMAGE_REGISTRY_DATABASE_READY = "true";
  await deactivateDeletedAccount("clerk-owner");
  assert.equal(registered[0]?.state, "deleting", "pending uploads are queued for durable retry");
  assert.equal(registered[1]?.state, "attached", "other owners are untouched");
  assert.equal(images.some((image) => image.id === "wrong-owner"), true, "webhook does not delete unverified blobs");
  console.log("Inspiration account erasure tests passed.");
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
