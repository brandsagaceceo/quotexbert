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

type ObjectRow = { pathname: string; ownerId: string; state: string; nextCheckAt: Date };
type Post = { id: string; authorId: string; status: string; active: boolean; imagePath: string | null; extras: string[] };
const now = new Date("2026-12-14T12:00:00Z");
const path = (owner: string, id: string) => `inspiration-submissions/${owner}/${id}.webp`;
const objects: ObjectRow[] = [
  { pathname: path("owner", "pending"), ownerId: "owner", state: "pending", nextCheckAt: now },
  { pathname: path("owner", "late"), ownerId: "owner", state: "pending", nextCheckAt: new Date(now.getTime() + 3600000) },
  { pathname: path("owner", "kept"), ownerId: "owner", state: "attached", nextCheckAt: now },
  { pathname: path("owner", "removed"), ownerId: "owner", state: "deleting", nextCheckAt: now },
  { pathname: path("owner", "wrong"), ownerId: "owner", state: "deleting", nextCheckAt: now },
  { pathname: path("owner", "shared"), ownerId: "owner", state: "deleting", nextCheckAt: now },
  { pathname: path("suspended", "hidden"), ownerId: "suspended", state: "attached", nextCheckAt: now },
];
const posts: Post[] = [
  { id: "active", authorId: "owner", status: "published", active: true, imagePath: path("owner", "kept"), extras: [] },
  { id: "inactive", authorId: "owner", status: "hidden", active: false, imagePath: null, extras: [path("owner", "removed")] },
  { id: "other", authorId: "other", status: "published", active: true, imagePath: path("owner", "wrong"), extras: [] },
  { id: "still-active", authorId: "owner", status: "published", active: true, imagePath: path("owner", "shared"), extras: [] },
  { id: "suspended", authorId: "suspended", status: "hidden", active: false, imagePath: path("suspended", "hidden"), extras: [] },
];
const deleted: string[] = [];
let fail = true;
const media = require("../lib/inspiration/media") as typeof import("../lib/inspiration/media");
mock("@/lib/inspiration/media", {
  isInspirationImagePath: media.isInspirationImagePath,
  deleteInspirationImage: async (pathname: string) => {
    if (fail && pathname === path("owner", "pending")) throw new Error("storage unavailable");
    deleted.push(pathname);
  },
});
const tx = {
  $queryRaw: async (_query: TemplateStringsArray, pathname: string) => objects.filter((object) => object.pathname === pathname),
  inspirationImageObject: {
    update: async ({ where, data }: { where: { pathname: string }; data: { state: string; nextCheckAt: Date } }) => {
      const object = objects.find((item) => item.pathname === where.pathname);
      if (!object) throw new Error("missing object");
      Object.assign(object, data);
    },
  },
  inspirationPost: {
    findMany: async ({ where }: { where: { OR: [{ imagePath: string }] } }) =>
      posts.filter((post) => post.imagePath === where.OR[0].imagePath || post.extras.includes(where.OR[0].imagePath))
        .map((post) => ({ ...post, author: { isActive: post.active } })),
    updateMany: async ({ where }: { where: { id: { in: string[] }; imagePath: string } }) => {
      for (const post of posts) if (where.id.in.includes(post.id) && post.imagePath === where.imagePath) post.imagePath = null;
    },
  },
  inspirationPostImage: {
    deleteMany: async ({ where }: { where: { postId: { in: string[] }; imagePath: string } }) => {
      for (const post of posts) if (where.postId.in.includes(post.id)) post.extras = post.extras.filter((item) => item !== where.imagePath);
    },
  },
};
mock("@/lib/prisma", {
  prisma: {
    inspirationImageObject: {
      findMany: async ({ where }: { where: { nextCheckAt: { lte: Date } } }) =>
        objects.filter((object) => object.nextCheckAt <= where.nextCheckAt.lte).map(({ pathname }) => ({ pathname })),
    },
    $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx),
  },
});
const { reconcileInspirationImages } = require("../lib/inspiration/image-reconciliation") as typeof import("../lib/inspiration/image-reconciliation");
const { GET } = require("../app/api/cron/contractor-receipt-reconciliation/route") as typeof import("../app/api/cron/contractor-receipt-reconciliation/route");

async function main() {
  await assert.rejects(reconcileInspirationImages(now), /DISABLED/);
  Object.assign(process.env, { INSPIRATION_IMAGE_REGISTRY_DATABASE_READY: "true", INSPIRATION_IMAGE_RECONCILIATION_ENABLED: "true", VERCEL_ENV: "preview", CRON_SECRET: "fictional-test-secret" });
  await assert.rejects(reconcileInspirationImages(now), /DISABLED/, "preview must be explicitly isolated");
  Object.assign(process.env, { QUOTEXBERT_PREVIEW_ISOLATED: "true", INSPIRATION_IMAGE_RECONCILIATION_PREVIEW_ENABLED: "true" });
  assert.equal((await GET(new Request("https://example.invalid", { headers: { authorization: "Bearer wrong" } }))).status, 401);
  process.env.VERCEL_ENV = "production";
  const first = await reconcileInspirationImages(now);
  assert.deepEqual(first, { checked: 6, retained: 2, deletionAttempts: 2, failed: 3 });
  assert.equal(objects[0]?.state, "deleting");
  assert.equal(objects[1]?.state, "pending", "an in-flight upload has a grace period");
  assert.deepEqual(posts[1]?.extras, [], "hidden inactive post is detached before storage deletion");
  assert.deepEqual(deleted, [path("owner", "removed")]);
  assert.equal(posts[2]?.imagePath, path("owner", "wrong"));
  assert.equal(posts[3]?.imagePath, path("owner", "shared"));
  assert.equal(posts[4]?.imagePath, path("suspended", "hidden"), "suspension and moderation do not authorize erasure");
  fail = false;
  await reconcileInspirationImages(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  assert.ok(deleted.includes(path("owner", "pending")), "failed deletion is retried");
  assert.ok(deleted.includes(path("owner", "late")), "interrupted upload is eventually removed");
  assert.equal(deleted.filter((item) => item === path("owner", "removed")).length, 2, "tombstones recheck late writes");
  assert.equal(posts[0]?.imagePath, path("owner", "kept"), "active post is retained");
  const mismatch = objects.find((object) => object.pathname === path("owner", "wrong"));
  assert.ok(mismatch);
  mismatch.nextCheckAt = new Date(0);
  const response = await GET(new Request("https://example.invalid", { headers: { authorization: "Bearer fictional-test-secret" } }));
  assert.equal(response.status, 207, "the authenticated endpoint reports incomplete cleanup");
  assert.equal((await response.json()).success, false);
  console.log("Inspiration image reconciliation tests passed.");
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
