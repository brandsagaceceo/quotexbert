import assert from "node:assert/strict";
import { NextRequest } from "next/server";

const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let admin = false;
let writesAllowed = false;
let tag: string | null = null;
let draftDays = 7;
let lastProduct: Record<string, unknown> | null = null;
const tx = {
  seoPublishingSettings: {
    findUnique: async () => ({ amazonCanadaTag: tag, inspirationDraftDays: draftDays }),
    upsert: async ({ update }: { update: { amazonCanadaTag: string | null; inspirationDraftDays: number } }) => {
      tag = update.amazonCanadaTag;
      draftDays = update.inspirationDraftDays;
    },
  },
  seoPublishingEvent: { create: async () => ({}) },
  seoArticle: { findFirst: async () => ({ id: "article" }) },
  affiliateProduct: {
    create: async ({ data }: { data: Record<string, unknown> }) => {
      lastProduct = data;
      return { id: "product" };
    },
  },
  inspirationModerationEvent: { create: async () => ({}) },
};
mock("@/lib/prisma", { prisma: { ...tx, $transaction: async (fn: (value: typeof tx) => Promise<void>) => fn(tx) } });
mock("@/lib/seo/admin-auth", { resolveSeoAdmin: async () => admin ? { id: "admin" } : null });
mock("@/lib/inspiration/feature-flags", { canWriteInspirationContent: () => writesAllowed });
const settings = require("../app/api/admin/inspiration/settings/route") as {
  GET: () => Promise<Response>;
  PUT: (request: Request) => Promise<Response>;
};
const products = require("../app/api/admin/inspiration/products/route") as {
  POST: (request: NextRequest) => Promise<Response>;
};
const put = (amazonCanadaTag: string, inspirationDraftDays = 7) => settings.PUT(new Request("http://localhost", {
  method: "PUT",
  body: JSON.stringify({ amazonCanadaTag, inspirationDraftDays }),
}));
const create = (trackingUrl: string, useConfiguredTag: string) => products.POST(new NextRequest("http://localhost", {
  method: "POST",
  body: JSON.stringify({
    productIdentifier: "fixture-123",
    name: "Verified cabinet",
    category: "kitchen-renovation",
    destinationUrl: "https://www.amazon.ca/dp/B012345678",
    trackingUrl,
    useConfiguredTag,
    description: "A verified cabinet suitable for renovation planning.",
    relatedBlogSlug: "verified-guide",
    imageRightsSource: "Owned image",
  }),
}));

async function main() {
  delete process.env.SEO_PUBLISHING_SCHEMA_READY;
  delete process.env.AMAZON_ASSOCIATES_SETTINGS_DATABASE_READY;
  assert.equal((await settings.GET()).status, 403);
  assert.equal((await put("example-20")).status, 403);
  admin = true;
  assert.equal((await put("example-20")).status, 403);
  writesAllowed = true;
  assert.equal((await settings.GET()).status, 503);
  assert.equal((await put("example-20")).status, 503);
  assert.equal((await create("", "on")).status, 503);
  assert.equal((await create("https://amazon.ca/dp/B012345678?tag=manual-20", "on")).status, 201);
  process.env.SEO_PUBLISHING_SCHEMA_READY = "true";
  assert.equal((await settings.GET()).status, 503);
  process.env.AMAZON_ASSOCIATES_SETTINGS_DATABASE_READY = "true";
  assert.equal((await put("bad&tag")).status, 400);
  assert.equal((await put("example-20", 2)).status, 400);
  assert.equal((await put("example-20", 3)).status, 200);
  assert.equal(draftDays, 3);
  assert.equal((await settings.GET()).status, 200);
  assert.equal((await create("", "on")).status, 201);
  assert.ok(lastProduct);
  assert.equal(Reflect.get(lastProduct, "trackingUrl"), "https://www.amazon.ca/dp/B012345678?tag=example-20");
  assert.equal(Reflect.get(lastProduct, "active"), false);
  assert.equal((await create("https://amazon.ca/dp/B012345678?tag=manual-20", "on")).status, 201);
  assert.ok(lastProduct);
  assert.equal(Reflect.get(lastProduct, "trackingUrl"), "https://amazon.ca/dp/B012345678?tag=manual-20");
  console.log("Amazon admin settings and candidate approval-gate tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
