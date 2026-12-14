import assert from "node:assert/strict";

const ModuleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new ModuleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let actor: string | null = "owner";
let active = true;
let saved = true;
let blocked = false;
const collections: { id: string; userId: string; name: string }[] = [];
const items = new Set<string>();
mock("@/lib/server-auth", {
  resolveAuthUser: async () => actor ? { user: { dbUserId: actor } } : { error: "Authentication required", status: 401 },
});
const prisma = {
    user: { findUnique: async () => ({ isActive: active }) },
    inspirationCollection: {
      count: async ({ where }: { where: { userId: string } }) => collections.filter((item) => item.userId === where.userId).length,
      create: async ({ data }: { data: { userId: string; name: string } }) => {
        const item = { id: `c${collections.length + 1}`, ...data };
        collections.push(item);
        return { id: item.id, name: item.name };
      },
      findMany: async ({ where }: { where: { userId: string } }) => collections.filter((item) => item.userId === where.userId).map((item) => ({ id: item.id, name: item.name, _count: { items: Number(items.has(item.id)) } })),
      findFirst: async ({ where }: { where: { id: string; userId: string } }) => collections.find((item) => item.id === where.id && item.userId === where.userId) ?? null,
      deleteMany: async ({ where }: { where: { id: string; userId: string } }) => {
        const index = collections.findIndex((item) => item.id === where.id && item.userId === where.userId);
        if (index >= 0) collections.splice(index, 1);
        items.delete(where.id);
      },
    },
    inspirationPost: { findFirst: async () => saved ? { id: "post", authorId: "creator" } : null },
    inspirationBlock: { findFirst: async () => blocked ? { blockerId: "creator" } : null },
    inspirationCollectionItem: {
      upsert: async ({ create }: { create: { collectionId: string } }) => { items.add(create.collectionId); },
      deleteMany: async ({ where }: { where: { collectionId: string } }) => { items.delete(where.collectionId); },
    },
  $executeRaw: async () => {},
  $transaction: async (run: (tx: object) => Promise<unknown>) => run(prisma),
};
mock("@/lib/prisma", { prisma });
const route = require("../app/api/inspiration/collections/route") as typeof import("../app/api/inspiration/collections/route");
const post = (body: object, origin = "https://example.test") => route.POST(new Request("https://example.test/api/inspiration/collections", {
  method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
}));

async function main() {
  process.env.INSPIRATION_FEED_ENABLED = "true";
  process.env.INSPIRATION_DATABASE_READY = "true";
  process.env.VERCEL_ENV = "preview";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.INSPIRATION_PREVIEW_WRITES_ENABLED = "true";
  delete process.env.INSPIRATION_COLLECTIONS_DATABASE_READY;
  assert.equal((await route.GET()).status, 200);
  assert.equal((await (await route.GET()).json()).available, false);
  assert.equal((await post({ action: "create", name: "Kitchen" })).status, 503);
  process.env.INSPIRATION_COLLECTIONS_DATABASE_READY = "true";
  actor = null;
  assert.equal((await route.GET()).status, 401);
  actor = "owner";
  active = false;
  assert.equal((await post({ action: "create", name: "Kitchen" })).status, 403);
  active = true;
  assert.equal((await post({ action: "create", name: "Kitchen" }, "https://other.test")).status, 403);
  assert.equal((await post({ action: "create", name: "x".repeat(5000) })).status, 400);
  assert.equal((await route.POST(new Request("https://example.test/api/inspiration/collections", { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" }))).status, 415);
  assert.equal((await post({ action: "create", name: "Contact me at person@example.test" })).status, 400);
  assert.equal((await post({ action: "create", name: "Kitchen" })).status, 201);
  assert.equal((await post({ action: "add", collectionId: "c1", slug: "post" })).status, 200);
  assert.equal(items.size, 1);
  assert.equal((await post({ action: "add", collectionId: "c1", slug: "post" })).status, 200);
  assert.equal(items.size, 1);
  actor = "other";
  assert.equal((await post({ action: "add", collectionId: "c1", slug: "post" })).status, 404);
  assert.equal((await post({ action: "delete", collectionId: "c1" })).status, 404);
  assert.deepEqual((await (await route.GET()).json()).collections, []);
  actor = "owner";
  blocked = true;
  assert.equal((await post({ action: "add", collectionId: "c1", slug: "post" })).status, 404);
  blocked = false;
  saved = false;
  assert.equal((await post({ action: "add", collectionId: "c1", slug: "post" })).status, 404);
  saved = true;
  assert.equal((await post({ action: "remove", collectionId: "c1", slug: "post" })).status, 200);
  assert.equal(items.size, 0);
  assert.equal((await post({ action: "delete", collectionId: "c1" })).status, 200);
  assert.equal(saved, true, "deleting a collection must not unsave posts");
  for (let index = 0; index < 50; index++) collections.push({ id: `limit-${index}`, userId: "owner", name: `Collection ${index}` });
  assert.equal((await post({ action: "create", name: "One too many" })).status, 429);
  console.log("Inspiration collection ownership and privacy tests passed.");
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
