import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { replaceBundleSection } from "../lib/seo/bundle-sections";

const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

const version = new Date("2026-12-10T10:00:00Z");
let claimCount = 0;
let savedBundle = false;
let articleContent = "Published guide";
const tx = {
  seoContentUpdateProposal: {
    findFirst: async ({ where }: { where: { reason: unknown } }) =>
      typeof where.reason === "string" ? { id: "proposal", updatedAt: version } : null,
    updateMany: async ({ where }: { where: { id: string; status: string; updatedAt: Date } }) => {
      assert.equal(where.id, "proposal");
      assert.equal(where.status, "pending");
      assert.equal(where.updatedAt, version);
      return { count: claimCount };
    },
  },
  inspirationContentBundle: {
    update: async () => { savedBundle = true; return { id: "bundle", scheduledFor: null }; },
  },
};
mock("@/lib/prisma", {
  prisma: {
    inspirationContentBundle: {
      findUnique: async () => ({
        id: "bundle", status: "pending_review", product: null,
        article: {
          id: "article", topicId: "topic", status: "published", updatedAt: version,
          title: "Title", excerpt: "Excerpt", content: articleContent,
          seoTitle: "SEO title", seoDescription: "SEO description",
          tags: "[]", affiliateProductIds: "[]",
        },
      }),
    },
    $transaction: async (run: (transaction: typeof tx) => Promise<unknown>) => run(tx),
  },
});
mock("@/lib/seo/admin-auth", { resolveSeoAdmin: async () => ({ id: "admin" }) });
mock("@/lib/inspiration/feature-flags", { canWriteInspirationContent: () => true });
mock("@/lib/inspiration/safety", { isSafeInspirationText: () => true, isApprovedAmazonCaUrl: () => true });
mock("@/lib/seo/topics", { APPROVED_SEO_TOPICS: [{ id: "topic" }] });
mock("@/lib/seo/article-validation", { parseSeoArticleEdits: (body: unknown) => body });
const { PATCH } = require("../app/api/admin/inspiration/bundles/[id]/route") as typeof import("../app/api/admin/inspiration/bundles/[id]/route");
const request = (articleUpdateDraft = "Guide update") => new NextRequest("http://localhost/api/admin/inspiration/bundles/bundle", {
  method: "PATCH",
  body: JSON.stringify({
    caption: "Caption", articleUpdateDraft, imagePrompt: "",
    imageAlt: "", shareTitle: "", shareDescription: "", scheduledFor: null,
  }),
});

async function main() {
  const context = { params: { id: "bundle" } };
  delete process.env.SEO_PUBLISHING_SCHEMA_READY;
  delete process.env.SEO_CONTENT_UPDATE_PROPOSALS_DATABASE_READY;
  assert.equal((await PATCH(request(), context)).status, 503);
  assert.equal(savedBundle, false);
  assert.equal((await PATCH(request(""), context)).status, 200);
  assert.equal(savedBundle, true);
  savedBundle = false;
  process.env.SEO_PUBLISHING_SCHEMA_READY = "true";
  process.env.SEO_CONTENT_UPDATE_PROPOSALS_DATABASE_READY = "true";
  assert.equal((await PATCH(request(), context)).status, 409);
  assert.equal(savedBundle, false);
  claimCount = 1;
  const response = await PATCH(request(), context);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).proposalId, "proposal");
  assert.equal(savedBundle, true);
  articleContent = replaceBundleSection(articleContent, "bundle", "Guide update")!;
  savedBundle = false;
  assert.equal((await PATCH(request(), context)).status, 409);
  assert.equal(savedBundle, false);
  console.log("Inspiration proposal concurrency checks passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
