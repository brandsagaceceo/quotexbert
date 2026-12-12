import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";

const ModuleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new ModuleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let signedIn = true;
let role: string | null = "homeowner";
let active = true;
let hasContractorProfile = false;
let authorId = "creator";
let created = 0;
let body = "";
let afterPostLookup: (() => void) | null = null;
const fixture = {
  id: "post", slug: "post", title: "Test", caption: "Test", category: "diy",
  contentType: "contractor", imageAlt: "Room", aiGenerated: false, beforeAfter: false,
  relatedBlogSlug: null, publishedAt: new Date(), products: [], _count: { likes: 0, comments: 1 },
  author: { id: "creator", displayName: "Creator", role: "contractor", contractorProfile: null },
};

mock("@clerk/nextjs/server", {
  auth: async () => ({ userId: signedIn ? "clerk-viewer" : null }),
});
mock("@/lib/server-auth", {
  resolveAuthUser: async () => signedIn
    ? { user: { dbUserId: "viewer" } }
    : { error: "Authentication required", status: 401 },
});
mock("@/lib/prisma", {
  prisma: {
    user: { findFirst: async () => ({
      id: "viewer", role, isActive: active, contractorProfile: hasContractorProfile ? { id: "profile" } : null,
    }) },
    inspirationPost: {
      findFirst: async () => {
        afterPostLookup?.();
        return { ...fixture, authorId };
      },
    },
    inspirationBlock: { findFirst: async () => null, findMany: async () => [] },
    inspirationPostLike: { findUnique: async () => null },
    inspirationPostSave: { findUnique: async () => null },
    inspirationFollow: { findUnique: async () => null },
    inspirationComment: {
      findMany: async () => [{
        id: "existing", body: "Existing comment", createdAt: new Date(),
        author: { id: "homeowner", displayName: "Homeowner", role: "homeowner", contractorProfile: null },
      }],
    },
    $transaction: async (run: (tx: object) => Promise<unknown>) => run({
      $queryRaw: async () => [{ role, isActive: active }],
      $executeRaw: async () => {},
      contractorProfile: { findUnique: async () => hasContractorProfile ? { id: "profile" } : null },
      inspirationComment: {
        count: async () => 0,
        create: async ({ data }: { data: { body: string } }) => {
          created++;
          body = data.body;
          return { id: "new", body, createdAt: new Date() };
        },
      },
    }),
  },
});

const { POST } = require("../app/api/inspiration/posts/[slug]/comments/route") as typeof import("../app/api/inspiration/posts/[slug]/comments/route");
const { GET } = require("../app/api/inspiration/posts/[slug]/route") as typeof import("../app/api/inspiration/posts/[slug]/route");
const params = { params: { slug: "post" } };
const comment = (text: string, extra: object = {}) => POST(new NextRequest(
  "http://localhost/api/inspiration/posts/post/comments",
  { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body: text, ...extra }) },
), params);
const detail = () => GET(new NextRequest("http://localhost/api/inspiration/posts/post"), params);

async function main() {
  process.env.INSPIRATION_FEED_ENABLED = "true";
  process.env.INSPIRATION_DATABASE_READY = "true";
  process.env.VERCEL_ENV = "production";

  let response = await detail();
  assert.equal((await response.json()).post.commentPermission, "allowed");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal((await comment("Helpful idea.")).status, 201);
  assert.equal(body, "Helpful idea.");
  assert.equal((await comment("Contact me at person@example.invalid")).status, 400);
  assert.equal(created, 1);

  role = "contractor";
  response = await detail();
  const contractorPost = (await response.json()).post;
  assert.equal(contractorPost.commentPermission, "homeowner-only");
  assert.equal(contractorPost.comments[0].body, "Existing comment");
  assert.equal((await comment("A reply.", { role: "homeowner", parentId: "existing" })).status, 403);
  authorId = "viewer";
  assert.equal((await comment("Replying to my own post.")).status, 403);
  assert.equal(created, 1);

  role = "homeowner";
  hasContractorProfile = true;
  assert.equal((await comment("Switched role.")).status, 403);
  assert.equal((await (await detail()).json()).post.commentPermission, "homeowner-only");
  assert.equal(created, 1);
  hasContractorProfile = false;
  afterPostLookup = () => { role = "contractor"; };
  assert.equal((await comment("A stale homeowner session.")).status, 403);
  assert.equal(created, 1);
  afterPostLookup = null;
  role = "admin";
  assert.equal((await comment("Another role.")).status, 403);
  role = "homeowner";
  active = false;
  assert.equal((await comment("Inactive account.")).status, 403);
  assert.equal((await (await detail()).json()).post.commentPermission, "homeowner-only");

  signedIn = false;
  assert.equal((await comment("Anonymous comment.")).status, 401);
  assert.equal((await (await detail()).json()).post.commentPermission, "sign-in");
  assert.equal(created, 1);

  const component = readFileSync("components/InspirationPostDetail.tsx", "utf8");
  assert.match(component, /post\.commentPermission === "allowed"\s*\?\s*\(\s*<form/);
  console.log("Inspiration comment permissions passed.");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
