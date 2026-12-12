import assert from "node:assert/strict";
import { buildCatalogueGuide, isCatalogueGuideRewritten } from "../lib/seo/catalogue-guide";
import { APPROVED_SEO_TOPICS } from "../lib/seo/topics";

for (const topic of APPROVED_SEO_TOPICS) {
  const guide = buildCatalogueGuide(topic);
  assert.ok(guide.content.split(/\s+/).length >= 400);
  assert.equal(isCatalogueGuideRewritten(guide.content, topic), false);
  assert.equal(isCatalogueGuideRewritten(guide.content.replace("Editorial note (remove before approval)", "Note"), topic), false);
  assert.deepEqual(guide.affiliateProductIds, []);
}
function requiredTopic() {
  const first = APPROVED_SEO_TOPICS[0];
  if (!first) throw new Error("Missing test topic");
  return first;
}
const topic = requiredTopic();
const rewritten = Array.from({ length: 5 }, (_, section) =>
  `## Reviewed section ${section + 1}\n\n${Array.from({ length: 90 }, (_, index) => `reviewed${section}word${index}`).join(" ")}`,
).join("\n\n");
assert.equal(isCatalogueGuideRewritten(rewritten, topic), true);

const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}
let admin = true;
let enabled = true;
let productsAvailable = true;
let existing = false;
let conflict = false;
let unsafe = false;
let settingsAvailable = true;
let pendingStarter = false;
let created: Record<string, unknown> | null = null;
let links: { articleId: string; productId: string }[] = [];
let content = buildCatalogueGuide(topic).content;
let articleStatus = "draft";
const product = {
  name: "Approved cabinet",
  destinationUrl: "https://www.amazon.ca/dp/B012345678",
  trackingUrl: "https://www.amazon.ca/dp/B012345678?tag=example-20",
};
const tx = {
  $queryRaw: async () => settingsAvailable ? [{ id: "default" }] : [],
  seoArticle: {
    findFirst: async () => existing ? { id: "existing" } : null,
    findMany: async () => pendingStarter ? [{ topicId: topic.id, content: buildCatalogueGuide(topic).content }] : [],
    create: async ({ data }: { data: Record<string, unknown> }) => {
      if (conflict) throw { code: "P2002" };
      created = data;
      return { id: "article", title: data.title, slug: data.slug };
    },
  },
  affiliateProduct: { findMany: async () => [{ ...product, trackingUrl: unsafe ? "https://other.example/?tag=x" : product.trackingUrl }] },
  affiliateProductArticle: { createMany: async ({ data }: { data: typeof links }) => { links = data; } },
  seoPublishingEvent: { create: async () => ({}) },
};
mock("@/lib/seo/admin-auth", { resolveSeoAdmin: async () => admin ? { id: "admin" } : null });
mock("@/lib/inspiration/feature-flags", { canWriteInspirationContent: () => enabled });
mock("@/lib/seo/catalogue-selection", { selectSeoCatalogueProductIds: async () => productsAvailable ? ["p1"] : [] });
mock("@/lib/prisma", { prisma: {
  $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx),
  seoArticle: {
    findMany: async () => [],
    findUnique: async () => ({
      id: "article", status: articleStatus, updatedAt: new Date("2026-01-01"),
      slotKey: `catalogue-guide-v1-${topic.id}`, topicId: topic.id, content,
    }),
    updateMany: async () => ({ count: 1 }),
  },
} });
const createRoute = require("../app/api/admin/seo-articles/catalogue-guide/route") as { POST: (request: Request) => Promise<Response> };
const actionRoute = require("../app/api/admin/seo-articles/[id]/action/route") as { POST: (request: Request, context: { params: { id: string } }) => Promise<Response> };
const create = (topicId: string) => createRoute.POST(new Request("http://localhost", { method: "POST", body: JSON.stringify({ topicId }) }));
const approve = () => actionRoute.POST(new Request("http://localhost", { method: "POST", body: JSON.stringify({ action: "approve" }) }), { params: { id: "article" } });

async function main() {
  admin = false;
  assert.equal((await create(topic.id)).status, 403);
  admin = true;
  enabled = false;
  assert.equal((await create(topic.id)).status, 403);
  enabled = true;
  assert.equal((await create("unknown")).status, 400);
  productsAvailable = false;
  assert.equal((await create(topic.id)).status, 409);
  productsAvailable = true;
  settingsAvailable = false;
  assert.equal((await create(topic.id)).status, 503);
  settingsAvailable = true;
  existing = true;
  assert.equal((await create(topic.id)).status, 409);
  existing = false;
  pendingStarter = true;
  assert.equal((await create(topic.id)).status, 409);
  pendingStarter = false;
  unsafe = true;
  assert.equal((await create(topic.id)).status, 409);
  unsafe = false;
  assert.equal((await create(topic.id)).status, 201);
  assert.ok(created);
  const draft: Record<string, unknown> = created;
  assert.equal(draft.status, "draft");
  assert.equal(draft.scheduledFor, null);
  assert.equal(draft.slotKey, `catalogue-guide-v1-${topic.id}`);
  assert.deepEqual(links, [{ articleId: "article", productId: "p1" }]);
  conflict = true;
  assert.equal((await create(topic.id)).status, 409);
  assert.equal((await approve()).status, 400);
  content = rewritten;
  assert.equal((await approve()).status, 200);
  articleStatus = "approved";
  assert.equal((await approve()).status, 409);
  console.log("Private catalogue guide creation and review gate tests passed");
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
