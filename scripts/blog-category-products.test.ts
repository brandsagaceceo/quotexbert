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

let published = true;
let productQueries = 0;
let selected = false;
let selectedActive = true;
let articleCategory = "Kitchen";
let articleTitle = "Cabinet planning";
let expectedCategory = "kitchen-renovation";
let mode: "manual" | "automatic" | null = null;
let invalidMode = false;
const product = {
  id: "approved",
  name: "Verified cabinet",
  category: "kitchen-renovation",
  merchant: "Amazon.ca",
  description: "An approved example product.",
  destinationUrl: "https://www.amazon.ca/dp/B012345678",
  trackingUrl: "https://www.amazon.ca/dp/B012345678?tag=example-20",
};
mock("@/lib/prisma", {
  prisma: {
    seoArticle: { findFirst: async () => published ? { id: "article", category: articleCategory, title: articleTitle, affiliateProducts: selected ? [{ productId: "selected" }] : [] } : null },
    seoPublishingEvent: { findFirst: async () => invalidMode ? { detail: "invalid" } : mode ? { detail: JSON.stringify({ mode }) } : null },
    affiliateProduct: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        productQueries++;
        if ("id" in where) {
          assert.deepEqual(where, { id: { in: ["selected"] }, active: true, editorialStatus: "approved", verificationStatus: "verified" });
          return selectedActive ? [{ ...product, id: "selected" }] : [];
        }
        assert.deepEqual(where, { OR: [{ relatedBlogSlug: "dynamic-article" }, { category: expectedCategory }], active: true, editorialStatus: "approved", verificationStatus: "verified" });
        return [product, { ...product, id: "bad", trackingUrl: "https://other.example/?tag=x" }];
      },
    },
    inspirationPost: { findFirst: async () => null },
  },
});
mock("@/lib/inspiration/feature-flags", { isInspirationFeedEnabled: () => true });
const { GET } = require("../app/api/blog/[slug]/products/route") as {
  GET: (request: Request, context: { params: { slug: string } }) => Promise<Response>;
};

async function main() {
  const context = { params: { slug: "dynamic-article" } };
  published = false;
  assert.equal((await GET(new Request("http://localhost"), context)).status, 404);
  assert.equal(productQueries, 0);
  published = true;
  const response = await GET(new Request("http://localhost"), context);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(data.products.map((item: { id: string }) => item.id), ["approved"]);
  assert.match(data.disclosure, /Amazon Associate/);
  selected = true;
  const withSelection = await (await GET(new Request("http://localhost"), context)).json();
  assert.deepEqual(withSelection.products.map((item: { id: string }) => item.id), ["selected", "approved"]);
  selectedActive = false;
  const afterDeactivation = await (await GET(new Request("http://localhost"), context)).json();
  assert.deepEqual(afterDeactivation.products.map((item: { id: string }) => item.id), ["approved"]);
  mode = "manual";
  selectedActive = true;
  const manual = await (await GET(new Request("http://localhost"), context)).json();
  assert.deepEqual(manual.products.map((item: { id: string }) => item.id), ["selected"]);
  selected = false;
  const emptyManual = await (await GET(new Request("http://localhost"), context)).json();
  assert.deepEqual(emptyManual.products, []);
  invalidMode = true;
  assert.equal((await GET(new Request("http://localhost"), context)).status, 500);
  invalidMode = false;
  mode = "automatic";
  articleCategory = "Outdoor";
  articleTitle = "Planning a deck repair";
  expectedCategory = "decks-fences";
  assert.equal((await GET(new Request("http://localhost"), context)).status, 200);
  console.log("Published blog category recommendations tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
