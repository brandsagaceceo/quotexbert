import assert from "node:assert/strict";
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
let marked: string[] = [];
let status = "pending";
let activeAtModeration = true;
mock("@/lib/seo/admin-auth", { resolveSeoAdmin: async () => ({ id: "admin" }) });
mock("@/lib/prisma", {
  prisma: {
    inspirationPost: { findUnique: async () => ({
      id: "post", slug: "post", status, authorId: "owner", imagePath: "private",
      imageUrl: null, title: "Room", caption: "Room update", imageAlt: "Room",
      ownershipConfirmedAt: new Date(), publicationPermissionAt: new Date(),
      clientPermissionAt: null, contentType: "before_after", relatedBlogSlug: null,
      additionalImages: [{ id: "extra-a" }, { id: "extra-b" }],
    }) },
    user: { findUnique: async () => ({ role: "homeowner" }) },
    inspirationPostProduct: { findMany: async () => [] },
    $transaction: async (run: (tx: object) => Promise<void>) => run({
      $executeRaw: async () => {},
      user: { findUnique: async () => ({ isActive: activeAtModeration }) },
      inspirationPostImage: { updateMany: async ({ where, data }: { where: { id: { in: string[] } }; data: { reviewedBy: string } }) => {
        assert.equal(data.reviewedBy, "admin"); marked = where.id.in;
      } },
      inspirationPost: { update: async ({ data }: { data: { status: string } }) => { status = data.status; } },
      inspirationModerationEvent: { create: async () => {} },
      inspirationContentBundle: { updateMany: async () => {} },
    }),
  },
});
const { PATCH } = require("../app/api/admin/inspiration/posts/[id]/route") as typeof import("../app/api/admin/inspiration/posts/[id]/route");
const request = (reviewedImageIds: string[]) => new NextRequest("https://example.test/api/admin/inspiration/posts/post", {
  method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({
    action: "approve", reviewedImageIds,
    imageReview: { contactDetailsReviewed: true, qrCodesReviewed: true, businessAdvertisementsReviewed: true, privateInformationReviewed: true, imageRightsReviewed: true },
  }),
});
async function main() {
  Object.assign(process.env, { INSPIRATION_FEED_ENABLED: "true", INSPIRATION_DATABASE_READY: "true", INSPIRATION_GALLERY_DATABASE_READY: "true", VERCEL_ENV: "production" });
  assert.equal((await PATCH(request(["extra-a"]), { params: { id: "post" } })).status, 400);
  assert.equal(status, "pending");
  assert.deepEqual(marked, []);
  activeAtModeration = false;
  assert.equal((await PATCH(request(["extra-a", "extra-b"]), { params: { id: "post" } })).status, 409);
  assert.equal(status, "pending");
  assert.deepEqual(marked, []);
  activeAtModeration = true;
  assert.equal((await PATCH(request(["extra-a", "extra-b"]), { params: { id: "post" } })).status, 200);
  assert.equal(status, "published");
  assert.deepEqual(marked, ["extra-a", "extra-b"]);
  console.log("Inspiration gallery moderation tests passed.");
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
