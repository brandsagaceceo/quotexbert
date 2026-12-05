import assert from "node:assert/strict";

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

let authorized = false;
let budgetCalls = 0;
mock("@/lib/seo/admin-auth", {
  resolveSeoAdmin: async () => (authorized ? { id: "admin" } : null),
});
mock("@/lib/prisma", {
  prisma: { seoArticle: { findMany: async () => [] } },
});
mock("@/lib/ai-usage-budget", {
  getSeoDraftBudget: async () => {
    budgetCalls += 1;
    throw new Error("Budget unavailable");
  },
});
const { GET } = require("../app/api/admin/seo-articles/route");

async function main() {
  assert.equal((await GET()).status, 403);
  assert.equal(budgetCalls, 0);
  authorized = true;
  const response = await GET();
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.articles, []);
  assert.equal(body.budget, null);
  assert.match(body.budgetError, /unavailable/);
  console.log("SEO admin budget tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
