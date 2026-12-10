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
let enabled = false;
let reads = 0;
let expectedCategory = "kitchen-renovation";
const product = {
  id: "p1",
  name: "Approved cabinet",
  destinationUrl: "https://www.amazon.ca/dp/B012345678",
  trackingUrl: "https://www.amazon.ca/dp/B012345678?tag=example-20",
};
mock("@/lib/inspiration/feature-flags", { canWriteInspirationContent: () => enabled });
mock("@/lib/prisma", { prisma: { affiliateProduct: {
  findMany: async ({ where }: { where: Record<string, unknown> }) => {
    reads++;
    assert.deepEqual(where, { category: expectedCategory, active: true, editorialStatus: "approved", verificationStatus: "verified" });
    return [
      product,
      { ...product, id: "bad", trackingUrl: "https://example.com/?tag=x" },
      { ...product, id: "p2" },
      { ...product, id: "p3" },
      { ...product, id: "p4" },
    ];
  },
} } });
const { selectSeoCatalogueProductIds } = require("../lib/seo/catalogue-selection") as typeof import("../lib/seo/catalogue-selection");
const { APPROVED_SEO_TOPICS } = require("../lib/seo/topics") as typeof import("../lib/seo/topics");

async function main() {
  const topic = APPROVED_SEO_TOPICS[0];
  assert.ok(topic);
  assert.deepEqual(await selectSeoCatalogueProductIds(topic), []);
  assert.equal(reads, 0);
  enabled = true;
  assert.deepEqual(await selectSeoCatalogueProductIds(topic), ["p1", "p2", "p3"]);
  expectedCategory = "flooring-installation-repair";
  assert.deepEqual(await selectSeoCatalogueProductIds({ ...topic, category: "Flooring", query: "basement flooring", titleBrief: "Basement flooring" }), ["p1", "p2", "p3"]);
  expectedCategory = "decks-fences";
  assert.deepEqual(await selectSeoCatalogueProductIds({ ...topic, category: "Outdoor", query: "deck repair", titleBrief: "Deck repairs" }), ["p1", "p2", "p3"]);
  assert.deepEqual(await selectSeoCatalogueProductIds({ ...topic, category: "General", query: "unknown", titleBrief: "general renovation" }), []);
  assert.equal(reads, 3);
  console.log("SEO catalogue selection tests passed");
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
