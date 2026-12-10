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
    seoArticle: { findFirst: async () => published ? { category: "Kitchen" } : null },
    affiliateProduct: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        productQueries++;
        assert.deepEqual(where, {
          OR: [{ relatedBlogSlug: "dynamic-article" }, { category: "kitchen-renovation" }],
          active: true,
          editorialStatus: "approved",
          verificationStatus: "verified",
        });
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
  console.log("Published blog category recommendations tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
