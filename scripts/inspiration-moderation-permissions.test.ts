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

let authorRole = "contractor";
let imageRightsSource = "licensed";
let clientPermissionAt: Date | null = null;
let publishedStatus: string | null = null;

mock("@/lib/seo/admin-auth", {
  resolveSeoAdmin: async () => ({ id: "moderator" }),
});
mock("@/lib/inspiration/feature-flags", {
  canWriteInspirationContent: () => true,
});
mock("@/lib/inspiration/safety", {
  INSPIRATION_IMAGE_REVIEW_MARKER: "[IMAGE_REVIEW]",
  isSafeInspirationText: () => true,
});
mock("@/app/blog/blog-metadata", { blogPostMetadata: {} });
mock("@/lib/prisma", {
  prisma: {
    inspirationPost: {
      findUnique: async () => ({
        id: "post",
        slug: "kitchen-inspiration",
        status: "pending",
        authorId: "author",
        imagePath: "uploads/licensed-image.webp",
        imageUrl: null,
        title: "Kitchen inspiration",
        caption: "A bright, welcoming kitchen.",
        imageAlt: "A bright kitchen.",
        ownershipConfirmedAt: new Date(),
        publicationPermissionAt: new Date(),
        clientPermissionAt,
        contentType: "tip",
        relatedBlogSlug: null,
        imageRightsSource,
      }),
    },
    user: {
      findUnique: async () => ({ role: authorRole }),
    },
    inspirationPostProduct: {
      findMany: async () => [],
    },
    $transaction: async (run: (transaction: object) => Promise<unknown>) =>
      run({
        inspirationPost: {
          update: async ({ data }: { data: { status: string } }) => {
            publishedStatus = data.status;
          },
        },
        inspirationModerationEvent: {
          create: async () => ({}),
        },
        inspirationContentBundle: {
          updateMany: async () => ({ count: 0 }),
        },
      }),
  },
});

const { PATCH } = require("../app/api/admin/inspiration/posts/[id]/route") as {
  PATCH: (
    request: NextRequest,
    context: { params: { id: string } },
  ) => Promise<Response>;
};

async function approve() {
  publishedStatus = null;
  return PATCH(
    new NextRequest("http://localhost/api/admin/inspiration/posts/post", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "approve",
        title: "Kitchen inspiration",
        caption: "A bright, welcoming kitchen.",
        imageReview: {
          contactDetailsReviewed: true,
          qrCodesReviewed: true,
          businessAdvertisementsReviewed: true,
          privateInformationReviewed: true,
          imageRightsReviewed: true,
        },
      }),
    }),
    { params: { id: "post" } },
  );
}

async function main() {
  process.env.INSPIRATION_FEED_ENABLED = "true";
  process.env.INSPIRATION_DATABASE_READY = "true";
  process.env.VERCEL_ENV = "production";

  const licensedContractorPost = await approve();
  assert.equal(licensedContractorPost.status, 200);
  assert.equal(publishedStatus, "published");

  imageRightsSource = "owned";
  const ownedContractorPostWithoutPermission = await approve();
  assert.equal(ownedContractorPostWithoutPermission.status, 409);
  assert.equal(
    (await ownedContractorPostWithoutPermission.json()).error,
    "Client permission is required for contractor project photos.",
  );
  assert.equal(publishedStatus, null);

  clientPermissionAt = new Date();
  const ownedContractorPostWithPermission = await approve();
  assert.equal(ownedContractorPostWithPermission.status, 200);
  assert.equal(publishedStatus, "published");

  authorRole = "homeowner";
  clientPermissionAt = null;
  const homeownerOwnedPost = await approve();
  assert.equal(homeownerOwnedPost.status, 200);
  assert.equal(publishedStatus, "published");

  console.log("Inspiration moderation permission checks passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
