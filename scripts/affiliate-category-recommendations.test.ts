import assert from "node:assert/strict";
import { getRecommendationCategory } from "../lib/inspiration/recommendation-category";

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
let queries = 0;
const product = {
  id: "approved",
  name: "Fixture cabinet",
  category: "kitchen-renovation",
  merchant: "Amazon.ca",
  description: "An approved example product.",
  destinationUrl: "https://www.amazon.ca/dp/B012345678",
  trackingUrl: "https://www.amazon.ca/dp/B012345678?tag=example-20",
};
mock("@/lib/prisma", {
  prisma: {
    affiliateProduct: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        queries++;
        assert.deepEqual(where, {
          category: "kitchen-renovation",
          active: true,
          editorialStatus: "approved",
          verificationStatus: "verified",
        });
        return [
          product,
          {
            ...product,
            id: "untagged",
            trackingUrl: "https://www.amazon.ca/dp/B012345678",
          },
          {
            ...product,
            id: "spoofed",
            trackingUrl: "https://amazon.ca.attacker.example/?tag=example-20",
          },
          {
            ...product,
            id: "bad-destination",
            destinationUrl: "https://attacker.example",
          },
        ];
      },
    },
  },
});
const { GET } = require("../app/api/inspiration/products/route") as {
  GET: (request: Request) => Promise<Response>;
};
const get = (category: string) =>
  GET(
    new Request(
      `http://localhost/api/inspiration/products?category=${encodeURIComponent(category)}`,
    ),
  );

async function main() {
  assert.equal(
    getRecommendationCategory("A bright KITCHEN with oak cabinets"),
    "kitchen-renovation",
  );
  assert.equal(
    getRecommendationCategory("Replace bathroom tile"),
    "bathroom-renovation",
  );
  for (const [label, expected] of [
    ["Kitchens", "kitchen-renovation"],
    ["Bathrooms", "bathroom-renovation"],
    ["Basements", "basement-renovation"],
    ["Living rooms", "living-room"],
    ["living-room", "living-room"],
    ["Bedrooms", "bedroom"],
    ["Floors", "flooring-installation-repair"],
    ["Decks", "decks-fences"],
    ["fences", "decks-fences"],
    ["landscapes", "landscaping"],
  ] as const) {
    assert.equal(getRecommendationCategory(label), expected, label);
  }
  assert.equal(
    getRecommendationCategory("Something completely different"),
    null,
  );
  delete process.env.INSPIRATION_FEED_ENABLED;
  delete process.env.INSPIRATION_DATABASE_READY;
  assert.equal((await get("kitchen-renovation")).status, 404);
  assert.equal(queries, 0);
  process.env.INSPIRATION_FEED_ENABLED = "true";
  process.env.INSPIRATION_DATABASE_READY = "true";
  assert.equal((await get("arbitrary-category")).status, 400);
  assert.equal(queries, 0);
  const response = await get("kitchen-renovation");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const result = await response.json();
  assert.deepEqual(
    result.products.map((item: { id: string }) => item.id),
    ["approved"],
  );
  assert.match(result.disclosure, /Amazon Associate/);
  assert.equal(result.feedPost, null);
  console.log("Affiliate category eligibility and safe-link tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
