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

let admin = true;
let enabled = true;
let status = "approved";
let updateCount = 1;
let currentMode: "automatic" | "manual" | null = null;
let lastCreatedAt = new Date("2099-01-01T00:00:00.000Z");
let deleted = 0;
let links: { articleId: string; productId: string }[] = [];
let savedEvent: { action: string; detail: string; actorId: string; createdAt: Date } | null = null;
const product = {
  id: "p1",
  name: "Approved cabinet",
  category: "kitchen-renovation",
  relatedBlogSlug: "other-article",
  active: true,
  editorialStatus: "approved",
  verificationStatus: "verified",
  destinationUrl: "https://www.amazon.ca/dp/B012345678",
  trackingUrl: "https://www.amazon.ca/dp/B012345678?tag=example-20",
};
let products = [product];
const article = () => ({
  id: "article",
  slug: "kitchen-article",
  title: "Kitchen planning",
  category: "Kitchen",
  status,
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  affiliateProducts: [{ product }],
});
const db = {
  seoArticle: {
    findUnique: async () => article(),
    updateMany: async ({ data }: { data: Record<string, unknown> }) => {
      assert.deepEqual(data, { status: "draft", approvedAt: null });
      return { count: updateCount };
    },
  },
  affiliateProduct: { findMany: async () => products },
  affiliateProductArticle: {
    deleteMany: async () => { deleted++; links = []; },
    createMany: async ({ data }: { data: typeof links }) => { links = data; },
  },
  seoPublishingEvent: {
    findFirst: async () => currentMode ? { detail: JSON.stringify({ mode: currentMode }), createdAt: lastCreatedAt } : null,
    create: async ({ data }: { data: NonNullable<typeof savedEvent> }) => { savedEvent = data; },
  },
};
mock("@/lib/seo/admin-auth", { resolveSeoAdmin: async () => admin ? { id: "admin" } : null });
mock("@/lib/inspiration/feature-flags", {
  canWriteInspirationContent: () => enabled,
  isInspirationFeedEnabled: () => enabled,
});
mock("@/lib/prisma", { prisma: { ...db, $transaction: async (run: (tx: typeof db) => Promise<unknown>) => run(db) } });
const route = require("../app/api/admin/seo-articles/[id]/catalogue/route") as {
  GET: (request: Request, context: { params: { id: string } }) => Promise<Response>;
  PUT: (request: Request, context: { params: { id: string } }) => Promise<Response>;
};
const context = { params: { id: "article" } };
const put = (mode: string, productIds: string[]) => route.PUT(new Request("http://localhost", {
  method: "PUT", body: JSON.stringify({ mode, productIds }),
}), context);

async function main() {
  admin = false;
  assert.equal((await put("manual", ["p1"])).status, 403);
  admin = true;
  enabled = false;
  assert.equal((await put("manual", ["p1"])).status, 403);
  enabled = true;
  assert.equal((await put("manual", ["p1", "p1"])).status, 400);
  status = "published";
  assert.equal((await put("manual", ["p1"])).status, 409);
  status = "approved";
  updateCount = 0;
  assert.equal((await put("manual", ["p1"])).status, 409);
  updateCount = 1;
  products = [{ ...product, active: false }];
  assert.equal((await put("manual", ["p1"])).status, 400);
  products = [{ ...product, category: "bathroom-renovation" }];
  assert.equal((await put("manual", ["p1"])).status, 400);
  products = [{ ...product, trackingUrl: "https://other.example/?tag=x" }];
  assert.equal((await put("manual", ["p1"])).status, 400);
  assert.equal(deleted, 0);
  products = [product];
  currentMode = "automatic";
  assert.equal((await put("manual", ["p1"])).status, 200);
  assert.deepEqual(links, [{ articleId: "article", productId: "p1" }]);
  assert.ok(savedEvent);
  const event: NonNullable<typeof savedEvent> = savedEvent;
  assert.equal(event.action, "catalogue_selection_mode");
  assert.deepEqual(JSON.parse(event.detail), { mode: "manual", productIds: ["p1"] });
  assert.equal(event.actorId, "admin");
  assert.ok(event.createdAt > lastCreatedAt);
  currentMode = "manual";
  const data = await (await route.GET(new Request("http://localhost"), context)).json();
  assert.equal(data.mode, "manual");
  assert.deepEqual(data.selectedIds, ["p1"]);
  products = [];
  assert.equal((await put("automatic", [])).status, 200);
  assert.deepEqual(links, []);
  console.log("SEO catalogue controls and approval reset tests passed");
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
