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
const product = {
  id: "product-1",
  name: "Approved cabinet",
  category: "kitchen-renovation",
  description: "A verified cabinet option for renovation planning.",
  destinationUrl: "https://www.amazon.ca/dp/B012345678",
  trackingUrl: "https://www.amazon.ca/dp/B012345678?tag=example-20",
  relatedBlogSlug: "toronto-kitchen-renovation-costs-2025",
};
let products = [product];
let recentlyFeatured = false;
let existing = false;
let created: Record<string, unknown> | null = null;
let failUnique = false;
let scheduleDays = 3;
let settingsAvailable = true;
let olderDraft: { caption: string; articleUpdateDraft: string } | null = null;
let markFeaturedOnCreate = false;
let lockCount = 0;
const tx = {
    $queryRaw: async (parts: TemplateStringsArray, ...values: unknown[]) => {
      assert.match(parts.join("?"), /SELECT 1 AS locked FROM pg_advisory_xact_lock/);
      assert.deepEqual(values, ["QuoteXbert", "curated-inspiration-v1"]);
      lockCount++;
      return [];
    },
    seoPublishingSettings: {
      findUnique: async () => settingsAvailable ? { inspirationDraftDays: scheduleDays } : null,
    },
    affiliateProduct: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        assert.equal(where.active, true);
        assert.equal(where.editorialStatus, "approved");
        assert.equal(where.verificationStatus, "verified");
        return products;
      },
    },
    inspirationContentBundle: {
      findUnique: async () => (existing ? { id: "bundle" } : null),
      findMany: async () =>
        recentlyFeatured ? [{ productId: product.id }] : [],
      findFirst: async ({ where }: { where: { discoverySource: string; caption: string; articleUpdateDraft: string } }) =>
        olderDraft &&
        where.discoverySource === "curated_catalog" &&
        where.caption === olderDraft.caption &&
        where.articleUpdateDraft === olderDraft.articleUpdateDraft
          ? { id: "older-bundle" }
          : null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (failUnique) {
          existing = true;
          throw { code: "P2002" };
        }
        created = data;
        if (markFeaturedOnCreate) recentlyFeatured = true;
        return { id: "bundle" };
      },
    },
    seoArticle: { findFirst: async () => null },
};
let transactionQueue = Promise.resolve();
mock("@/lib/prisma", {
  prisma: {
    ...tx,
    $transaction: async (run: (transaction: typeof tx) => Promise<unknown>) => {
      let release!: () => void;
      const previous = transactionQueue;
      transactionQueue = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      try { return await run(tx); } finally { release(); }
    },
  },
});
const { createCuratedInspirationDraft, isCuratedInspirationDraftingEnabled } =
  require("../lib/inspiration/curated-drafts") as typeof import("../lib/inspiration/curated-drafts");
const { GET } = require("../app/api/cron/inspiration-drafts/route") as {
  GET: (request: Request) => Promise<Response>;
};
const call = (authorization?: string) =>
  GET(
    new Request("http://localhost", {
      headers: authorization ? { authorization } : {},
    }),
  );

async function main() {
  process.env.CRON_SECRET = "test-secret";
  process.env.VERCEL_ENV = "production";
  process.env.INSPIRATION_FEED_ENABLED = "true";
  process.env.INSPIRATION_DATABASE_READY = "true";
  delete process.env.INSPIRATION_DRAFT_AUTOMATION_ENABLED;
  assert.equal((await call("Bearer wrong")).status, 401);
  assert.equal((await call("Bearer test-secret")).status, 200);
  assert.equal(isCuratedInspirationDraftingEnabled(), false);
  process.env.INSPIRATION_DRAFT_AUTOMATION_ENABLED = "true";
  assert.equal(isCuratedInspirationDraftingEnabled(), false);
  process.env.INSPIRATION_DRAFT_AUTOMATION_LIVE_APPROVED = "true";
  assert.equal(isCuratedInspirationDraftingEnabled(), true);
  const now = new Date("2026-04-06T15:00:00Z");
  delete process.env.INSPIRATION_CONFIGURED_DRAFT_SCHEDULE_ENABLED;
  settingsAvailable = false;
  products = [];
  assert.equal((await createCuratedInspirationDraft(now)).kind, "no-eligible-product");
  products = [product];
  settingsAvailable = true;
  process.env.INSPIRATION_CONFIGURED_DRAFT_SCHEDULE_ENABLED = "true";
  assert.equal(
    (await createCuratedInspirationDraft(new Date("2026-04-06T13:59:00Z"))).kind,
    "outside-schedule",
  );
  assert.equal(
    (await createCuratedInspirationDraft(new Date("2026-04-07T15:00:00Z"))).kind,
    "outside-schedule",
  );
  settingsAvailable = false;
  await assert.rejects(() => createCuratedInspirationDraft(now), /INSPIRATION_DRAFT_SCHEDULE_UNAVAILABLE/);
  settingsAvailable = true;
  scheduleDays = 6;
  await assert.rejects(() => createCuratedInspirationDraft(now), /INSPIRATION_DRAFT_SCHEDULE_UNAVAILABLE/);
  scheduleDays = 3;
  recentlyFeatured = true;
  assert.equal(
    (await createCuratedInspirationDraft(now)).kind,
    "no-eligible-product",
  );
  recentlyFeatured = false;
  products = [
    {
      ...product,
      trackingUrl: "https://amazon.ca.attacker.example/?tag=example-20",
    },
  ];
  assert.equal(
    (await createCuratedInspirationDraft(now)).kind,
    "no-eligible-product",
  );
  products = [product];
  assert.equal((await createCuratedInspirationDraft(now)).kind, "created");
  assert.ok(created);
  const draft = created as Record<string, unknown>;
  assert.equal(draft.status, "pending_review");
  assert.equal(draft.idempotencyKey, "curated-inspiration-v1-2026-04-06");
  assert.equal(draft.relatedBlogSlug, product.relatedBlogSlug);
  assert.equal(draft.productId, product.id);
  assert.match(String(draft.articleUpdateDraft), /Approved cabinet/);
  assert.match(String(draft.articleUpdateDraft), /As an Amazon Associate/);
  assert.equal(draft.postId, undefined);
  assert.equal(draft.imageRightsSource, undefined);
  assert.match(String(draft.imagePrompt), /original renovation scene/i);
  olderDraft = {
    caption: String(draft.caption),
    articleUpdateDraft: String(draft.articleUpdateDraft),
  };
  assert.equal((await createCuratedInspirationDraft(new Date("2026-06-08T15:00:00Z"))).kind, "no-eligible-product");
  products = [{ ...product, description: "An updated verified cabinet option." }];
  assert.equal((await createCuratedInspirationDraft(new Date("2026-06-08T15:00:00Z"))).kind, "created");
  products = [product];
  olderDraft = null;
  existing = false;
  failUnique = true;
  assert.equal(
    (await createCuratedInspirationDraft(now)).kind,
    "already-created",
  );
  scheduleDays = 7;
  existing = false;
  failUnique = false;
  assert.equal((await createCuratedInspirationDraft(new Date("2026-04-07T10:00:00Z"))).kind, "created");
  recentlyFeatured = false;
  markFeaturedOnCreate = true;
  const concurrent = await Promise.all([
    createCuratedInspirationDraft(new Date("2026-04-08T10:00:00Z")),
    createCuratedInspirationDraft(new Date("2026-04-09T10:00:00Z")),
  ]);
  assert.deepEqual(concurrent.map((result) => result.kind), ["created", "no-eligible-product"]);
  assert.ok(lockCount >= 2);
  delete process.env.CRON_SECRET;
  assert.equal((await call("Bearer test-secret")).status, 503);
  console.log(
    "Curated inspiration draft gating, eligibility and idempotency tests passed",
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
