import assert from "node:assert/strict";
import { NextRequest } from "next/server";

const ModuleConstructor = require("node:module").Module as new (
  id: string,
) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new ModuleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

const author = {
  id: "creator",
  displayName: "person@example.invalid",
  role: "contractor",
  contractorProfile: {
    companyName: "Call 416-555-1234",
    slug: "public-contact-page",
    verified: true,
    isActive: true,
  },
};
const safeProduct = {
  id: "safe",
  name: "Paint brush",
  merchant: "Amazon.ca",
  category: "painting",
  description: "For painting trim.",
  destinationUrl: "https://www.amazon.ca/dp/B000000001",
  trackingUrl: "https://www.amazon.ca/dp/B000000001?tag=example-20",
};
const post = {
  id: "post",
  slug: "shelves",
  title: "Call 416-555-1234",
  caption: "Email person@example.invalid",
  imageAlt: "123 Main Street",
  authorId: "creator",
  author,
  category: "painting",
  contentType: "contractor",
  aiGenerated: false,
  beforeAfter: false,
  relatedBlogSlug: null,
  publishedAt: new Date(),
  products: [
    { product: safeProduct },
    { product: { ...safeProduct, id: "unsafe", description: "Contact us" } },
  ],
  _count: { likes: 1, comments: 2 },
  comments: [
    { id: "safe", body: "A helpful idea.", author },
    { id: "unsafe", body: "Visit example.com", author },
  ],
};
const comments = [
  { id: "safe", body: "A helpful idea.", createdAt: new Date(), author },
  { id: "unsafe", body: "Visit example.com", createdAt: new Date(), author },
];
let signedIn = false;
let listWhere: Record<string, unknown> | undefined;
let listSelect: Record<string, unknown> | undefined;

function assertReviewed(where: Record<string, unknown>) {
  assert.deepEqual(where.imagePath, { not: null });
  assert.match(JSON.stringify(where.moderationEvents), /feed-image-review-v2/);
}

mock("@clerk/nextjs/server", { auth: async () => ({ userId: null }) });
mock("@/lib/server-auth", {
  resolveAuthUser: async () =>
    signedIn
      ? { user: { dbUserId: "viewer" } }
      : { error: "Authentication required", status: 401 },
});
mock("@/lib/prisma", {
  prisma: {
    inspirationPost: {
      findMany: async ({
        where,
        select,
      }: {
        where: Record<string, unknown>;
        select: Record<string, unknown>;
      }) => {
        assertReviewed(where);
        listWhere = where;
        listSelect = select;
        return [post];
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        assertReviewed(where);
        return post;
      },
    },
    inspirationComment: { findMany: async () => comments },
    inspirationBlock: {
      findMany: async () => [{ blockerId: "viewer", blockedId: "blocked" }],
    },
    inspirationFollow: { findMany: async () => [] },
  },
});

const { GET: list } = require("../app/api/inspiration/posts/route");
const { GET: detail } = require("../app/api/inspiration/posts/[slug]/route");
const {
  GET: listComments,
} = require("../app/api/inspiration/posts/[slug]/comments/route");
const { generateMetadata: postMetadata } = require("../app/feed/[slug]/page");
const {
  generateMetadata: creatorMetadata,
} = require("../app/feed/creators/[creatorId]/page");

async function main() {
  process.env.INSPIRATION_FEED_ENABLED = "true";
  process.env.INSPIRATION_DATABASE_READY = "true";
  const params = { params: { slug: post.slug } };
  const listPayload = await (
    await list(new NextRequest("http://localhost/api/inspiration/posts"))
  ).json();
  const listPost = listPayload.posts[0];
  assert.equal(listPost.title, "Renovation inspiration");
  assert.equal(listPost.caption, "Description unavailable pending review.");
  assert.equal(listPost.imageAlt, "Renovation inspiration");
  assert.equal(listPost.creator.name, "QuoteXbert member");
  assert.equal(listPost.creator.profileUrl, "/feed/creators/creator");
  assert.deepEqual(
    listPost.comments.map((item: { id: string }) => item.id),
    ["safe"],
  );
  const anonymousSaved = await list(
    new NextRequest("http://localhost/api/inspiration/posts?saved=1"),
  );
  assert.equal(anonymousSaved.status, 401);
  const anonymousFollowing = await list(
    new NextRequest("http://localhost/api/inspiration/posts?following=1"),
  );
  assert.equal(anonymousFollowing.status, 401);
  signedIn = true;
  const savedResponse = await list(
    new NextRequest("http://localhost/api/inspiration/posts?saved=1"),
  );
  assert.equal(savedResponse.status, 200);
  assert.equal(savedResponse.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(listWhere?.saves, { some: { userId: "viewer" } });
  assert.deepEqual(listWhere?.authorId, { notIn: ["blocked"] });
  process.env.INSPIRATION_COLLECTIONS_DATABASE_READY = "true";
  assert.equal((await list(new NextRequest("http://localhost/api/inspiration/posts?saved=1&collection=private"))).status, 200);
  assert.deepEqual(listWhere?.saves, { some: { userId: "viewer", collectionItems: { some: { collectionId: "private", userId: "viewer" } } } });
  assert.match(JSON.stringify(listSelect?.comments), /blocked/);
  const followingResponse = await list(
    new NextRequest("http://localhost/api/inspiration/posts?following=1"),
  );
  assert.equal(followingResponse.status, 200);
  assert.deepEqual(listWhere?.author, {
    inspirationFollowsReceived: { some: { followerId: "viewer" } },
  });
  assert.deepEqual(listWhere?.authorId, { notIn: ["blocked"] });
  signedIn = false;
  assert.deepEqual(
    listPost.products.map((item: { id: string }) => item.id),
    ["safe"],
  );

  const detailPayload = await (
    await detail(
      new NextRequest("http://localhost/api/inspiration/posts/shelves"),
      params,
    )
  ).json();
  assert.equal(detailPayload.post.creator.profileUrl, "/feed/creators/creator");
  assert.deepEqual(
    detailPayload.post.comments.map((item: { id: string }) => item.id),
    ["safe"],
  );
  const commentsPayload = await (
    await listComments(
      new NextRequest(
        "http://localhost/api/inspiration/posts/shelves/comments",
      ),
      params,
    )
  ).json();
  assert.deepEqual(
    commentsPayload.comments.map((item: { id: string }) => item.id),
    ["safe"],
  );
  const metadata = await postMetadata(params);
  const creator = await creatorMetadata({ params: { creatorId: "creator" } });
  const output = JSON.stringify([
    listPayload,
    detailPayload,
    commentsPayload,
    metadata,
    creator,
  ]);
  assert.doesNotMatch(
    output,
    /416-555-1234|person@example\.invalid|123 Main Street|example\.com|public-contact-page/,
  );
  assert.match(JSON.stringify(creator), /QuoteXbert member/);
  process.env.INSPIRATION_GALLERY_DATABASE_READY = "true";
  post.beforeAfter = true;
  Object.assign(post, { additionalImages: [{ id: "after", position: 1 }] });
  const gallery = await (await list(new NextRequest("http://localhost/api/inspiration/posts"))).json();
  assert.equal(gallery.posts[0].images.length, 2);
  assert.match(gallery.posts[0].images[1], /image=after/);
  assert.equal(gallery.posts[0].comparisonAvailable, true);
  assert.match(JSON.stringify(listSelect?.additionalImages), /reviewedAt/);
  const detailGallery = await (await detail(new NextRequest("http://localhost/api/inspiration/posts/shelves"), params)).json();
  assert.equal(detailGallery.post.comparisonAvailable, true);
  Object.assign(post, { additionalImages: [{ id: "later", position: 2 }] });
  const missingPair = await (await list(new NextRequest("http://localhost/api/inspiration/posts"))).json();
  assert.equal(missingPair.posts[0].comparisonAvailable, false);
  console.log("Inspiration public privacy tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
