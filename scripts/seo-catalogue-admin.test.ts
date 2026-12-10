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
let fail = false;
let reads = 0;
mock("@/lib/seo/admin-auth", { resolveSeoAdmin: async () => ({ id: "admin" }) });
mock("@/lib/ai-usage-budget", { getSeoDraftBudget: async () => null });
mock("@/lib/inspiration/feature-flags", { isInspirationFeedEnabled: () => enabled });
mock("@/lib/prisma", { prisma: {
  seoArticle: { findMany: async () => [{ id: "article", status: "draft", tags: "[]", affiliateProductIds: "[]" }] },
  affiliateProductArticle: { findMany: async () => {
    reads++;
    if (fail) throw new Error("unavailable");
    return [{ articleId: "article", product: { id: "p1", name: "Cabinet", active: true, editorialStatus: "approved", verificationStatus: "verified" } }];
  } },
} });
const { GET } = require("../app/api/admin/seo-articles/route") as { GET: () => Promise<Response> };

async function main() {
  let data = await (await GET()).json();
  assert.equal(data.articles[0].catalogueProducts, null);
  assert.equal(reads, 0);
  enabled = true;
  data = await (await GET()).json();
  assert.deepEqual(data.articles[0].catalogueProducts.map((item: { id: string }) => item.id), ["p1"]);
  fail = true;
  data = await (await GET()).json();
  assert.equal(data.articles[0].catalogueProducts, null);
  assert.match(data.catalogueError, /unavailable/i);
  console.log("SEO catalogue review availability tests passed");
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
