import assert from "node:assert/strict";
import { NextRequest } from "next/server";

const moduleConstructor = require("node:module").Module as new (
  id: string,
) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let blockQuery: unknown;
let postQuery: unknown;
let commentsRead = false;
let blocks = [
  { blockerId: "viewer", blockedId: "blocked-by-viewer" },
  { blockerId: "blocked-viewer", blockedId: "viewer" },
];
mock("@/lib/prisma", {
  prisma: {
    inspirationBlock: {
      findMany: async (query: unknown) => {
        blockQuery = query;
        return blocks;
      },
    },
    inspirationPost: {
      findMany: async (query: unknown) => {
        postQuery = query;
        return [];
      },
      findFirst: async () => ({ id: "post", authorId: "blocked-viewer" }),
    },
    inspirationComment: {
      findMany: async () => {
        commentsRead = true;
        return [];
      },
    },
    user: { findFirst: async () => ({ id: "viewer" }) },
  },
});
mock("@/lib/server-auth", {
  resolveAuthUser: async () => ({ user: { dbUserId: "viewer" } }),
});
mock("@clerk/nextjs/server", {
  auth: async () => ({ userId: "clerk-viewer" }),
});

const { GET: listPosts } = require("../app/api/inspiration/posts/route");
const {
  GET: listComments,
} = require("../app/api/inspiration/posts/[slug]/comments/route");

async function main() {
  process.env.INSPIRATION_FEED_ENABLED = "true";
  process.env.INSPIRATION_DATABASE_READY = "true";
  const response = await listPosts(
    new NextRequest("http://localhost/api/inspiration/posts"),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(blockQuery, {
    where: { OR: [{ blockerId: "viewer" }, { blockedId: "viewer" }] },
    select: { blockerId: true, blockedId: true },
  });
  assert.deepEqual(
    (postQuery as { where: { authorId: unknown } }).where.authorId,
    {
      notIn: ["blocked-by-viewer", "blocked-viewer"],
    },
  );
  await listPosts(
    new NextRequest(
      "http://localhost/api/inspiration/posts?creator=blocked-viewer",
    ),
  );
  assert.deepEqual((postQuery as { where: { AND: unknown } }).where.AND, [
    { authorId: "blocked-viewer" },
  ]);
  assert.deepEqual(
    (postQuery as { where: { authorId: unknown } }).where.authorId,
    { notIn: ["blocked-by-viewer", "blocked-viewer"] },
  );

  const commentResponse = await listComments(
    new NextRequest("http://localhost/api/inspiration/posts/example/comments"),
    { params: { slug: "example" } },
  );
  assert.equal(commentResponse.status, 404);
  assert.equal(commentsRead, false);

  blocks = [];
  const allowed = await listComments(
    new NextRequest("http://localhost/api/inspiration/posts/example/comments"),
    { params: { slug: "example" } },
  );
  assert.equal(allowed.status, 200);
  assert.equal(commentsRead, true);
  console.log("Inspiration blocking tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
