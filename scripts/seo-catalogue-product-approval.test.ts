import assert from "node:assert/strict";

const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}
let mode: "manual" | "automatic" | null = null;
let writes = 0;
let locks = 0;
let updates = 0;
const product = {
  id: "p1",
  destinationUrl: "https://www.amazon.ca/dp/B012345678",
  trackingUrl: "https://www.amazon.ca/dp/B012345678?tag=example-20",
  relatedBlogSlug: "dynamic-article",
  verificationStatus: "unverified",
  editorialStatus: "pending",
  active: false,
};
const tx = {
  affiliateProduct: { update: async () => { updates++; return { id: "p1", name: "Product", active: true, verificationStatus: "verified", editorialStatus: "approved" }; } },
  seoArticle: { findFirst: async () => ({ id: "article" }) },
  $queryRaw: async () => { locks++; return [{ id: "article" }]; },
  seoPublishingEvent: { findFirst: async () => mode ? { detail: JSON.stringify({ mode }) } : null },
  affiliateProductArticle: { upsert: async () => { writes++; } },
  inspirationModerationEvent: { create: async () => ({}) },
};
mock("@/lib/seo/admin-auth", { resolveSeoAdmin: async () => ({ id: "admin" }) });
mock("@/lib/inspiration/feature-flags", { canWriteInspirationContent: () => true });
mock("@/lib/prisma", { prisma: {
  affiliateProduct: { findUnique: async () => product },
  seoArticle: { findFirst: async () => ({ id: "article" }) },
  $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx),
} });
const { PATCH } = require("../app/api/admin/inspiration/products/[id]/route") as {
  PATCH: (request: Request, context: { params: { id: string } }) => Promise<Response>;
};
const approve = () => PATCH(new Request("http://localhost", {
  method: "PATCH",
  body: JSON.stringify({ action: "approve", destinationVerified: true, associatesTagVerified: true, imageRightsReviewed: true }),
}), { params: { id: "p1" } });

async function main() {
  delete process.env.SEO_PUBLISHING_SCHEMA_READY;
  assert.equal((await approve()).status, 503);
  assert.equal(updates, 0);
  process.env.SEO_PUBLISHING_SCHEMA_READY = "true";
  assert.equal((await approve()).status, 200);
  assert.equal(writes, 1);
  mode = "manual";
  assert.equal((await approve()).status, 200);
  assert.equal(writes, 1);
  mode = "automatic";
  assert.equal((await approve()).status, 200);
  assert.equal(writes, 2);
  assert.equal(locks, 3);
  console.log("Catalogue approval respects article selection mode");
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
