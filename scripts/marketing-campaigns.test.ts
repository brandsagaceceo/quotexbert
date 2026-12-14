import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import vm from "node:vm";
import { build, type Plugin } from "esbuild";
import { Prisma } from "@prisma/client";
import { blogPostMetadata } from "../app/blog/blog-metadata";
import { isCampaignContentApproved, isEligibleCampaign, marketingAdsEnabled, parseCampaignDraft, type CampaignEligibility } from "../lib/marketing/campaigns";

const now = new Date("2026-12-15T12:00:00Z");
const fixture: CampaignEligibility = {
  kind: "sponsored_article", title: "Tools for renovation", description: "Explore a renovation guide.",
  placements: '["job_board","homepage"]', audience: "contractors", specialty: "Kitchen",
  status: "approved", enabled: true, startsAt: new Date("2026-12-01"), endsAt: new Date("2026-12-31"),
  approvedAt: new Date("2026-11-30"), approvedBy: "admin", inquiryId: "inquiry", articleId: "article",
  inquiry: { businessCategory: "supplier", status: "reviewing" },
  image: { inquiryId: "inquiry", reviewStatus: "approved" },
  article: { id: "article", slug: "fictional-tools-guide", content: "Sponsored content\n\nFixture guide.", status: "published", approvedAt: now, publishedAt: now, affiliateProducts: [] },
  productId: null, product: null,
};
const keys = ["MARKETING_DATABASE_READY", "MARKETING_CAMPAIGNS_DATABASE_READY", "MARKETING_ADS_ENABLED", "MARKETING_ADS_LIVE_APPROVED", "QUOTEXBERT_PREVIEW_ISOLATED", "VERCEL_ENV", "INSPIRATION_FEED_ENABLED", "INSPIRATION_DATABASE_READY", "SEO_PUBLISHING_SCHEMA_READY"] as const;
function withEnvironment(run: () => void) {
  const saved = keys.map((key) => process.env[key]);
  try { keys.forEach((key) => delete process.env[key]); run(); }
  finally { keys.forEach((key, index) => { if (saved[index] === undefined) delete process.env[key]; else process.env[key] = saved[index]; }); }
}
function enablePreview() {
  Object.assign(process.env, { MARKETING_DATABASE_READY: "true", MARKETING_CAMPAIGNS_DATABASE_READY: "true", MARKETING_ADS_ENABLED: "true", QUOTEXBERT_PREVIEW_ISOLATED: "true", VERCEL_ENV: "preview" });
}

test("campaigns default off and production needs explicit live approval", () => withEnvironment(() => {
  assert.equal(marketingAdsEnabled(), false);
  enablePreview();
  assert.equal(marketingAdsEnabled(), true);
  process.env.VERCEL_ENV = "production";
  assert.equal(marketingAdsEnabled(), false);
  process.env.MARKETING_ADS_LIVE_APPROVED = "true";
  assert.equal(marketingAdsEnabled(), true);
}));

test("approval, creative withdrawal, dates, audience, specialty and disclosure gate serving", () => withEnvironment(() => {
  enablePreview();
  const eligible = (campaign: CampaignEligibility) => isEligibleCampaign(campaign, "job_board", "contractors", "kitchen", now);
  assert.equal(eligible(fixture), true);
  assert.equal(eligible({ ...fixture, status: "draft" }), false);
  assert.equal(eligible({ ...fixture, enabled: false }), false);
  assert.equal(eligible({ ...fixture, approvedBy: null }), false);
  assert.equal(eligible({ ...fixture, startsAt: new Date("2026-12-16") }), false);
  assert.equal(eligible({ ...fixture, endsAt: now }), false);
  assert.equal(eligible({ ...fixture, image: null }), false);
  assert.equal(eligible({ ...fixture, image: { inquiryId: "other", reviewStatus: "approved" } }), false);
  assert.equal(eligible({ ...fixture, image: { inquiryId: "inquiry", reviewStatus: "rejected" } }), false);
  assert.equal(eligible({ ...fixture, inquiry: { ...fixture.inquiry, businessCategory: "contractor" } }), false);
  assert.equal(eligible({ ...fixture, article: { ...fixture.article, content: "A guide without a disclosure." } }), false);
  const staticSlug = Object.keys(blogPostMetadata)[0];
  assert.ok(staticSlug);
  assert.equal(eligible({ ...fixture, article: { ...fixture.article, slug: staticSlug } }), false);
  assert.equal(isEligibleCampaign(fixture, "inspiration_feed", "contractors", "kitchen", now), false);
  assert.equal(isEligibleCampaign(fixture, "job_board", "homeowners", "kitchen", now), false);
  assert.equal(isEligibleCampaign(fixture, "job_board", "contractors", "bathroom", now), false);
}));

test("affiliate campaign requires a verified linked product and enabled recommendations", () => withEnvironment(() => {
  enablePreview();
  const affiliate: CampaignEligibility = {
    ...fixture, kind: "affiliate", productId: "product",
    article: { ...fixture.article, affiliateProducts: [{ productId: "product" }] },
    product: { active: true, editorialStatus: "approved", verificationStatus: "verified", name: "Fixture drill", merchant: "Amazon.ca", category: "Tools", description: "A drill for projects.", trackingUrl: "https://www.amazon.ca/dp/B000000000?tag=fixture-20", destinationUrl: "https://www.amazon.ca/dp/B000000000", articles: [{ articleId: "article" }] },
  };
  assert.equal(isCampaignContentApproved(affiliate, now), false);
  Object.assign(process.env, { INSPIRATION_FEED_ENABLED: "true", INSPIRATION_DATABASE_READY: "true", SEO_PUBLISHING_SCHEMA_READY: "true" });
  assert.equal(isCampaignContentApproved(affiliate, now), true);
  assert.equal(isCampaignContentApproved({ ...affiliate, article: { ...affiliate.article, affiliateProducts: [] } }, now), false);
  assert.equal(isCampaignContentApproved({ ...affiliate, product: { ...affiliate.product!, verificationStatus: "pending" } }, now), false);
  assert.equal(isCampaignContentApproved({ ...affiliate, product: { ...affiliate.product!, trackingUrl: "https://example.test/" } }, now), false);
}));

test("draft input rejects contact bypass, invalid dates and duplicate placements", () => {
  const draft = { inquiryId: "inquiry", imageId: "image", articleId: "article", productId: "", title: "Tool guide", description: "Renovation guide", specialty: "", kind: "supplier", audience: "both", placements: ["job_board"], startsAt: "2026-12-01", endsAt: "2026-12-31" };
  assert.ok(parseCampaignDraft(draft));
  assert.equal(parseCampaignDraft({ ...draft, description: "Contact us at person@example.test" }), null);
  assert.equal(parseCampaignDraft({ ...draft, startsAt: "2026-02-31" }), null);
  assert.equal(parseCampaignDraft({ ...draft, placements: ["job_board", "job_board"] }), null);
  assert.equal(parseCampaignDraft({ ...draft, kind: "affiliate" }), null);
});

test("measurement deduplicates receipts and rejects ineligible or mismatched events", async () => {
  const receipts = new Set<string>();
  const analytics: unknown[] = [];
  let allowed = true;
  const prisma = {
    marketingAdSettings: { findUnique: async () => ({ enabled: true }) },
    marketingCampaign: { findUnique: async () => ({ ...fixture, id: "campaign" }) },
    marketingAdEventReceipt: { create: async ({ data }: { data: { id: string } }) => {
      if (receipts.has(data.id)) throw new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" });
      receipts.add(data.id);
    } },
    analytics: { create: async ({ data }: { data: unknown }) => { analytics.push(data); } },
    $transaction: async (run: (tx: unknown) => Promise<void>) => run(prisma),
  };
  const mocks: Record<string, unknown> = {
    "@/lib/prisma": { prisma },
    "@/lib/marketing/audience": { resolveMarketingAudience: async () => "contractors" },
    "@/lib/marketing/campaigns": { isEligibleCampaign: () => allowed, marketingAdsEnabled: () => true },
  };
  const plugin: Plugin = { name: "fixtures", setup(builder) {
    builder.onResolve({ filter: /^@\/lib\/(prisma|marketing\/audience|marketing\/campaigns)$/ }, (args) => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({ contents: `module.exports = globalThis.mocks[${JSON.stringify(args.path)}]`, loader: "js" }));
  } };
  const result = await build({ entryPoints: ["app/api/marketing/events/route.ts"], bundle: true, write: false, format: "cjs", platform: "node", packages: "external", plugins: [plugin], tsconfig: "tsconfig.json" });
  const exports = {};
  const context = { module: { exports }, exports, require: createRequire(import.meta.url), process, console, Request, Response, URL, TextDecoder, Uint8Array, Buffer, mocks };
  const output = result.outputFiles[0];
  assert.ok(output);
  vm.runInNewContext(output.text, context);
  const route = context.module.exports as { POST: (request: Request) => Promise<Response> };
  const makeRequest = (changes: object = {}) => new Request("https://example.test/api/marketing/events", {
    method: "POST", headers: { origin: "https://example.test", "content-type": "application/json" },
    body: JSON.stringify({ event: "impression", eventId: "b5e3b13e-a86c-41ed-9e66-7142fd722aca", campaignId: "campaign", placement: "job_board", specialty: "Kitchen", ...changes }),
  });
  assert.equal((await route.POST(makeRequest())).status, 204);
  assert.equal((await route.POST(makeRequest())).status, 204);
  assert.equal(analytics.length, 1);
  assert.equal((await route.POST(makeRequest({ event: "article_visit", articleSlug: "wrong" }))).status, 404);
  assert.equal((await route.POST(makeRequest({ event: "outbound_click", articleSlug: fixture.article.slug, productId: "other" }))).status, 404);
  allowed = false;
  assert.equal((await route.POST(makeRequest())).status, 404);
});

test("campaign administration requires manual review and activation approval", async () => {
  let admin = false;
  let liveApproved = false;
  const campaign = {
    ...fixture, status: "draft", enabled: false, approvedAt: null, approvedBy: null,
    startsAt: new Date("2020-01-01"), endsAt: new Date("2099-12-31"),
    article: { ...fixture.article, approvedAt: new Date("2020-01-01"), publishedAt: new Date("2020-01-01") },
    id: "campaign",
  };
  const notes: unknown[] = [];
  const prisma = {
    marketingCampaign: {
      findUnique: async () => campaign,
      updateMany: async ({ where, data }: { where: { status: string }; data: object }) => {
        if (where.status !== campaign.status) return { count: 0 };
        Object.assign(campaign, data);
        return { count: 1 };
      },
    },
    marketingInquiryActivity: { create: async ({ data }: { data: unknown }) => { notes.push(data); } },
    $transaction: async (run: (tx: unknown) => Promise<void>) => run(prisma),
  };
  const mocks: Record<string, unknown> = {
    "@/lib/prisma": { prisma },
    "@/lib/marketing/admin-auth": { resolveMarketingAdmin: async () => admin ? { id: "admin" } : null },
    "@/lib/marketing/campaigns": { isCampaignContentApproved, marketingCampaignRecordsAvailable: () => true, marketingAdsEnabled: () => liveApproved },
  };
  const plugin: Plugin = { name: "fixtures", setup(builder) {
    builder.onResolve({ filter: /^@\/lib\/(prisma|marketing\/admin-auth|marketing\/campaigns)$/ }, (args) => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({ contents: `module.exports = globalThis.mocks[${JSON.stringify(args.path)}]`, loader: "js" }));
  } };
  const result = await build({ entryPoints: ["app/api/admin/marketing/campaigns/[id]/route.ts"], bundle: true, write: false, format: "cjs", platform: "node", packages: "external", plugins: [plugin], tsconfig: "tsconfig.json" });
  const exports = {};
  const context = { module: { exports }, exports, require: createRequire(import.meta.url), process, console, Request, Response, URL, TextDecoder, Uint8Array, Buffer, mocks };
  const output = result.outputFiles[0];
  assert.ok(output);
  vm.runInNewContext(output.text, context);
  const route = context.module.exports as { PATCH: (request: Request, params: { params: { id: string } }) => Promise<Response> };
  const request = (action: string, confirmed = true) => new Request("https://example.test/api/admin/marketing/campaigns/campaign", {
    method: "PATCH", headers: { origin: "https://example.test", "content-type": "application/json" },
    body: JSON.stringify({ action, confirmed, note: "Manual review completed." }),
  });
  const params = { params: { id: "campaign" } };
  assert.equal((await route.PATCH(request("approve"), params)).status, 403);
  admin = true;
  assert.equal((await route.PATCH(request("approve", false), params)).status, 400);
  assert.equal((await route.PATCH(request("approve"), params)).status, 200);
  assert.equal(campaign.status, "approved");
  assert.equal(campaign.enabled, false);
  assert.equal((await route.PATCH(request("activate"), params)).status, 403);
  liveApproved = true;
  assert.equal((await route.PATCH(request("activate"), params)).status, 200);
  assert.equal(campaign.enabled, true);
  assert.equal((await route.PATCH(request("pause"), params)).status, 200);
  assert.equal(campaign.enabled, false);
  assert.equal(notes.length, 3);
});
