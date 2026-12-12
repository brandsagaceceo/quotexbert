import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { APPROVED_SEO_TOPICS } from "../lib/seo/topics";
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

const topic = APPROVED_SEO_TOPICS[0];
assert.ok(topic);
const content = [
  "A practical Ontario renovation guide for homeowners.",
  ...Array.from({ length: 5 }, (_, section) =>
    `## Planning step ${section + 1}\n\n${Array.from({ length: 145 }, (_, word) => `advice${section}item${word}`).join(" ")}`,
  ),
  `Use the [QuoteXbert calculator](${topic.internalLinks[0]}) to organize project details.`,
].join("\n\n");
const proposedData = {
  title: "A Practical Ontario Home Renovation Planning Guide",
  excerpt: "Learn how to plan a renovation scope, compare local quotes, choose materials, and prepare useful questions before work begins.",
  content: replaceBundleSection(content, "bundle", "## Product considerations\n\nReview current product details before deciding.")!,
  baseContent: content,
  seoTitle: "Ontario Renovation Planning: A Practical Homeowner Guide",
  seoDescription: "Plan an Ontario renovation with practical advice on scope, local quotes, material choices, timelines, and questions for qualified contractors.",
  tags: ["Ontario renovation", "homeowner planning"],
  affiliateProductIds: [],
};
const baseDate = new Date("2026-12-10T10:00:00.000Z");
const proposalDate = new Date("2026-12-10T11:00:00.000Z");
let article = {
  id: "article", topicId: topic.id, status: "published", updatedAt: baseDate,
  title: proposedData.title, excerpt: proposedData.excerpt, content,
  seoTitle: proposedData.seoTitle, seoDescription: proposedData.seoDescription,
  tags: JSON.stringify(proposedData.tags, null, 2), affiliateProductIds: "[]",
};
let proposal = {
  id: "proposal", articleId: "article", status: "pending", updatedAt: proposalDate,
  baseUpdatedAt: baseDate, createdAt: proposalDate, reason: "Inspiration bundle bundle editorial update",
  proposedData, reviewedBy: null as string | null, reviewedAt: null as Date | null,
};
let events: Array<Record<string, unknown>> = [];
let admin = true;
let enabled = true;
let failEvent = false;
let duplicatePublishedContent: string | null = null;
let proposalSelection: Record<string, unknown> | null = null;
let articleSelection: Record<string, unknown> | null = null;
const tx = {
  $queryRaw: async () => [],
  seoContentUpdateProposal: {
    findMany: async ({ select }: { select: Record<string, unknown> }) => {
      proposalSelection = select;
      return proposal.status === "pending" ? [proposal] : [];
    },
    findUnique: async () => structuredClone(proposal),
    updateMany: async ({ where, data }: { where: { id: string; status: string; updatedAt: Date }; data: { status: string; reviewedBy: string; reviewedAt: Date } }) => {
      if (proposal.id !== where.id || proposal.status !== where.status ||
        proposal.updatedAt.getTime() !== where.updatedAt.getTime()) return { count: 0 };
      proposal = { ...proposal, ...data };
      return { count: 1 };
    },
  },
  seoArticle: {
    findMany: async ({
      select,
      where,
    }: {
      select: Record<string, unknown>;
      where?: { id?: { not?: string }; status?: string };
    }) => {
      articleSelection = select;
      if (where?.status === "published" && where.id?.not) {
        return duplicatePublishedContent
          ? [{ content: duplicatePublishedContent }]
          : [];
      }
      return [article];
    },
    findUnique: async () => structuredClone(article),
    updateMany: async ({ where, data }: { where: { id: string; status: string; updatedAt: Date }; data: { content: string } }) => {
      if (article.id !== where.id || article.status !== where.status ||
        article.updatedAt.getTime() !== where.updatedAt.getTime()) return { count: 0 };
      article = { ...article, ...data, updatedAt: new Date("2026-12-10T12:00:00Z") };
      return { count: 1 };
    },
  },
  seoPublishingEvent: { create: async ({ data }: { data: Record<string, unknown> }) => {
    if (failEvent) throw new Error("event write failed");
    events.push(data);
  } },
};
mock("@/lib/prisma", {
  prisma: {
    ...tx,
    $transaction: async (run: (transaction: typeof tx) => Promise<void>) => {
      const oldProposal = structuredClone(proposal);
      const oldArticle = structuredClone(article);
      const oldEvents = [...events];
      try { return await run(tx); } catch (error) {
        proposal = oldProposal;
        article = oldArticle;
        events = oldEvents;
        throw error;
      }
    },
  },
});
mock("@/lib/seo/admin-auth", { resolveSeoAdmin: async () => admin ? { id: "admin" } : null });
mock("@/lib/inspiration/feature-flags", { canWriteInspirationContent: () => enabled });
const { GET, POST } = require("../app/api/admin/seo-articles/proposals/route") as typeof import("../app/api/admin/seo-articles/proposals/route");
const getRequest = () => new NextRequest("http://localhost/api/admin/seo-articles/proposals");
const request = (action: string, updatedAt = proposalDate.toISOString(), reviewedData: unknown = proposal.proposedData) =>
  new NextRequest("http://localhost/api/admin/seo-articles/proposals", {
    method: "POST",
    body: JSON.stringify({ id: "proposal", action, updatedAt, ...(action === "approve" ? { reviewedData } : {}) }),
  });

async function main() {
  admin = false;
  assert.equal((await GET(getRequest())).status, 403);
  assert.equal((await POST(request("approve"))).status, 403);
  admin = true;
  enabled = false;
  assert.equal((await POST(request("approve"))).status, 403);
  enabled = true;
  delete process.env.SEO_PUBLISHING_SCHEMA_READY;
  delete process.env.SEO_CONTENT_UPDATE_PROPOSALS_DATABASE_READY;
  assert.equal((await GET(getRequest())).status, 503);
  assert.equal((await POST(request("approve"))).status, 503);
  process.env.SEO_PUBLISHING_SCHEMA_READY = "true";
  assert.equal((await GET(getRequest())).status, 503);
  process.env.SEO_CONTENT_UPDATE_PROPOSALS_DATABASE_READY = "true";
  const listed = await (await GET(getRequest())).json();
  assert.equal(listed.proposals[0].article.content, content);
  assert.equal((await GET(new NextRequest("http://localhost/api/admin/seo-articles/proposals?summary=1"))).status, 200);
  assert.equal((proposalSelection as Record<string, unknown> | null)?.proposedData, false);
  assert.equal((articleSelection as Record<string, unknown> | null)?.content, false);
  assert.equal((await POST(request("approve", "2026-12-10T09:00:00Z"))).status, 409);
  assert.equal((await POST(request("approve", proposalDate.toISOString(), { ...proposedData, content: "Outdated review" }))).status, 409);
  article.updatedAt = new Date("2026-12-10T10:30:00Z");
  assert.equal((await POST(request("approve"))).status, 409);
  assert.equal(proposal.status, "pending");
  assert.equal(article.content, content);
  article.updatedAt = baseDate;
  article.content = `${content}\n\nAn edit at the same timestamp.`;
  assert.equal((await POST(request("approve"))).status, 409);
  assert.equal(proposal.status, "pending");
  article.content = content;
  proposal.proposedData = { ...proposedData, title: "An unreviewed title change" };
  assert.equal((await POST(request("approve"))).status, 409);
  assert.equal(proposal.status, "pending");
  assert.equal(events.length, 0);
  duplicatePublishedContent = proposedData.content;
  assert.equal((await POST(request("approve"))).status, 409);
  assert.equal(proposal.status, "pending");
  assert.equal(article.content, content);
  duplicatePublishedContent = null;
  proposal.proposedData = { ...proposedData, content: `${content}\n\nUnbounded legacy change` };
  assert.equal((await POST(request("approve"))).status, 409);
  assert.equal(proposal.status, "pending");
  proposal.proposedData = proposedData;
  failEvent = true;
  assert.equal((await POST(request("approve"))).status, 500);
  assert.equal(proposal.status, "pending");
  assert.equal(article.content, content);
  failEvent = false;
  assert.equal((await POST(request("approve"))).status, 200);
  assert.equal(article.content, proposedData.content);
  assert.equal(proposal.status, "approved");
  assert.equal(proposal.reviewedBy, "admin");
  assert.equal(events[0]?.action, "content_update_approved");
  assert.equal((await POST(request("approve"))).status, 409);
  proposal = { ...proposal, status: "pending", updatedAt: proposalDate };
  const savedContent = article.content;
  assert.equal((await POST(request("reject"))).status, 200);
  assert.equal(article.content, savedContent);
  assert.equal(proposal.status, "rejected");
  assert.equal(events[1]?.action, "content_update_rejected");
  console.log("SEO proposal review authorization and conflict tests passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
