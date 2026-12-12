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

const now = new Date("2026-04-06T15:00:00Z");
const approvedAt = new Date("2026-04-01T10:00:00Z");
const scheduledFor = new Date("2026-04-06T14:00:00Z");
const article = {
  id: "article",
  topicId: "whitby-kitchen-cabinet-replacement",
  slug: "new-whitby-kitchen-guide",
  title: "Planning a useful kitchen cabinet replacement in Whitby",
  excerpt:
    "Consider scope, materials, contractor quotes, timing and practical options before you begin.",
  content: `## Planning\n${"renovation ".repeat(150)}\n## Materials\n${"cabinets ".repeat(150)}\n## Quotes\n${"questions ".repeat(150)}`,
  seoTitle: "Planning kitchen cabinet replacements in Whitby",
  seoDescription:
    "A practical guide to planning cabinet replacement, comparing materials and reviewing contractor quotes in Whitby.",
  tags: "[]",
  affiliateProductIds: "[]",
  approvedAt,
  scheduledFor,
  updatedAt: approvedAt,
  status: "approved",
};
let enabled = false;
let paused = false;
let authorized = false;
let raced = false;
let duplicate = false;
let duplicateByContent = false;
let events = 0;
let published = false;
const tx = {
  $queryRaw: async (strings: TemplateStringsArray) =>
    strings.join("").includes('FROM "seo_articles"')
      ? authorized
        ? [{ id: article.id }]
        : []
      : [{ id: "default" }],
  seoPublishingSettings: {
    findUnique: async () => ({ autoPublish: enabled, paused, weeklyLimit: 3 }),
    update: async () => ({}),
  },
  seoArticle: {
    count: async () => (published ? 1 : 0),
    findMany: async ({
      where,
    }: {
      where: { status: string; id?: { in?: string[]; not?: string } };
    }) =>
      where.status === "approved"
        ? where.id?.in?.includes(article.id)
          ? [article]
          : []
        : duplicate
          ? [{
              slug: "other",
              title: duplicateByContent ? "A distinct article title" : article.title,
              topicId: "other",
              content: duplicateByContent ? article.content : "Different article content",
            }]
          : [],
    updateMany: async ({
      where,
    }: {
      where: { id: string; updatedAt: Date; approvedAt: Date };
    }) => {
      assert.equal(where.id, article.id);
      assert.equal(where.updatedAt, article.updatedAt);
      assert.equal(where.approvedAt, approvedAt);
      if (raced || published) return { count: 0 };
      published = true;
      return { count: 1 };
    },
  },
  seoPublishingEvent: {
    findFirst: async ({ where }: { where: { detail: string } }) => {
      assert.deepEqual(JSON.parse(where.detail), {
        approvedAt: approvedAt.toISOString(),
        scheduledFor: scheduledFor.toISOString(),
      });
      return authorized ? { actorId: "admin" } : null;
    },
    create: async () => {
      events++;
    },
  },
};
mock("@/lib/prisma", {
  prisma: {
    $transaction: async (
      run: (transaction: typeof tx) => Promise<unknown>,
      options: { isolationLevel: string },
    ) => {
      assert.equal(options.isolationLevel, "Serializable");
      return run(tx);
    },
  },
});
const { publishDueSeoArticle, isSeoScheduledPublishingEnabled } =
  require("../lib/seo/scheduled-publishing") as typeof import("../lib/seo/scheduled-publishing");
const { GET } = require("../app/api/cron/seo-publishing/route") as {
  GET: (request: Request) => Promise<Response>;
};
const call = (authorization?: string) =>
  GET(
    new Request("http://localhost/api/cron/seo-publishing", {
      headers: authorization ? { authorization } : {},
    }),
  );

async function main() {
  process.env.CRON_SECRET = "test-secret";
  process.env.VERCEL_ENV = "production";
  delete process.env.SEO_SCHEDULED_PUBLISHING_ENABLED;
  delete process.env.SEO_PUBLISHING_SCHEMA_READY;
  assert.equal((await call("Bearer wrong")).status, 401);
  assert.equal((await call("Bearer test-secret")).status, 200);
  assert.equal(isSeoScheduledPublishingEnabled(), false);
  process.env.SEO_SCHEDULED_PUBLISHING_ENABLED = "true";
  assert.equal(isSeoScheduledPublishingEnabled(), false);
  process.env.SEO_SCHEDULED_PUBLISHING_LIVE_APPROVED = "true";
  assert.equal(isSeoScheduledPublishingEnabled(), false);
  process.env.SEO_PUBLISHING_SCHEMA_READY = "true";
  assert.equal(isSeoScheduledPublishingEnabled(), true);
  assert.equal((await publishDueSeoArticle(now)).reason, "disabled");
  enabled = true;
  paused = true;
  assert.equal((await publishDueSeoArticle(now)).reason, "disabled");
  paused = false;
  assert.equal(
    (await publishDueSeoArticle(new Date("2026-04-07T15:00:00Z"))).reason,
    "outside_slot",
  );
  assert.equal((await publishDueSeoArticle(now)).publishedCount, 0);
  authorized = true;
  duplicate = true;
  assert.equal((await publishDueSeoArticle(now)).blockedCount, 1);
  duplicateByContent = true;
  assert.equal((await publishDueSeoArticle(now)).blockedCount, 1);
  duplicate = false;
  duplicateByContent = false;
  raced = true;
  assert.equal((await publishDueSeoArticle(now)).publishedCount, 0);
  raced = false;
  assert.equal((await publishDueSeoArticle(now)).publishedCount, 1);
  assert.equal(events, 1);
  assert.equal((await publishDueSeoArticle(now)).reason, "limit");
  assert.equal(events, 1);
  delete process.env.CRON_SECRET;
  assert.equal((await call("Bearer test-secret")).status, 503);
  console.log("SEO scheduled publication gating and approval tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
