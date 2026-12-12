import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canWriteInspirationContent } from "@/lib/inspiration/feature-flags";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import {
  hasDuplicateSeoArticleContent,
  parseSeoArticleEdits,
} from "@/lib/seo/article-validation";
import { APPROVED_SEO_TOPICS } from "@/lib/seo/topics";
import { isSafeBundleSectionUpdate } from "@/lib/seo/bundle-sections";
import { areSeoContentProposalsReady } from "@/lib/seo/feature-flags";

export const dynamic = "force-dynamic";

class ProposalConflict extends Error {}

function safeErrorType(error: unknown) {
  return error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name : "Error";
}

function matchesStoredArray(value: unknown[], stored: string): boolean {
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) && JSON.stringify(parsed) === JSON.stringify(value);
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  const admin = await resolveSeoAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!canWriteInspirationContent())
    return NextResponse.json({ error: "Guide update review is unavailable in this environment." }, { status: 403 });
  if (!areSeoContentProposalsReady())
    return NextResponse.json({ error: "Guide update review is disabled until its database schema is ready." }, { status: 503 });
  try {
    const summary = request.nextUrl.searchParams.get("summary") === "1";
    const proposals = await prisma.seoContentUpdateProposal.findMany({
      where: { status: "pending" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
      select: {
        id: true, articleId: true, baseUpdatedAt: true, updatedAt: true,
        createdAt: true, proposedData: !summary, reason: true,
      },
    });
    const articles = await prisma.seoArticle.findMany({
      where: { id: { in: proposals.map((proposal) => proposal.articleId) } },
      select: {
        id: true, title: true, status: true, updatedAt: true, content: !summary,
        excerpt: !summary, seoTitle: !summary, seoDescription: !summary, tags: !summary,
        affiliateProductIds: !summary,
      },
    });
    return NextResponse.json({
      proposals: proposals.map((proposal) => ({
        ...proposal,
        article: articles.find((article) => article.id === proposal.articleId) ?? null,
      })),
    });
  } catch (error) {
    console.error("[SEO_PROPOSALS] Failed to load", safeErrorType(error));
    return NextResponse.json({ error: "Guide update proposals are unavailable. Check database connectivity and the required schema." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const admin = await resolveSeoAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!canWriteInspirationContent())
    return NextResponse.json({ error: "Guide update review is unavailable in this environment." }, { status: 403 });
  if (!areSeoContentProposalsReady())
    return NextResponse.json({ error: "Guide update review is disabled until its database schema is ready." }, { status: 503 });
  try {
    const raw = await request.text();
    if (raw.length > 200_000) return NextResponse.json({ error: "Request is too large." }, { status: 413 });
    let body: unknown;
    try { body = JSON.parse(raw); } catch {
      return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
    }
    if (!body || typeof body !== "object" || !("id" in body) ||
      !("action" in body) || !("updatedAt" in body) ||
      typeof body.id !== "string" || !body.id || body.id.length > 200 ||
      (body.action !== "approve" && body.action !== "reject") ||
      typeof body.updatedAt !== "string" ||
      (body.action === "approve" && !("reviewedData" in body))) {
      return NextResponse.json({ error: "Invalid proposal action." }, { status: 400 });
    }
    const updatedAt = new Date(body.updatedAt);
    if (!Number.isFinite(updatedAt.getTime()))
      return NextResponse.json({ error: "Invalid proposal version." }, { status: 400 });
    const { id, action } = body;
    const reviewedData = "reviewedData" in body ? body.reviewedData : null;

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "seo_content_update_proposals" WHERE "id" = ${id} FOR UPDATE`;
      const proposal = await tx.seoContentUpdateProposal.findUnique({
        where: { id },
        select: { id: true, articleId: true, status: true, updatedAt: true, baseUpdatedAt: true, proposedData: true, reason: true },
      });
      if (!proposal || proposal.status !== "pending" || proposal.updatedAt.getTime() !== updatedAt.getTime())
        throw new ProposalConflict("Proposal changed. Refresh before reviewing it.");
      if (action === "approve" && JSON.stringify(reviewedData) !== JSON.stringify(proposal.proposedData))
        throw new ProposalConflict("Proposal changed. Refresh before reviewing it.");
      const claimed = await tx.seoContentUpdateProposal.updateMany({
        where: { id, status: "pending", updatedAt },
        data: { status: action === "approve" ? "approved" : "rejected", reviewedBy: admin.id, reviewedAt: new Date() },
      });
      if (claimed.count !== 1)
        throw new ProposalConflict("Proposal changed. Refresh before reviewing it.");

      if (action === "approve") {
        await tx.$queryRaw`SELECT "id" FROM "seo_articles" WHERE "id" = ${proposal.articleId} FOR UPDATE`;
        const article = await tx.seoArticle.findUnique({
          where: { id: proposal.articleId },
          select: {
            id: true, topicId: true, status: true, updatedAt: true, title: true,
            excerpt: true, content: true, seoTitle: true, seoDescription: true, tags: true, affiliateProductIds: true,
          },
        });
        if (!article || article.status !== "published" ||
          article.updatedAt.getTime() !== proposal.baseUpdatedAt.getTime())
          throw new ProposalConflict("The published article changed or is unavailable. Create a fresh proposal.");
        const topic = APPROVED_SEO_TOPICS.find((item) => item.id === article.topicId);
        const edits = topic ? parseSeoArticleEdits(proposal.proposedData, topic) : null;
        const baseContent = proposal.proposedData && typeof proposal.proposedData === "object" &&
          !Array.isArray(proposal.proposedData) && "baseContent" in proposal.proposedData
          ? proposal.proposedData.baseContent : null;
        if (typeof baseContent !== "string" || baseContent !== article.content)
          throw new ProposalConflict("The article changed or the proposal is from an older workflow. Reject it and prepare a fresh update.");
        if (!edits ||
          edits.title !== article.title || edits.excerpt !== article.excerpt ||
          edits.seoTitle !== article.seoTitle || edits.seoDescription !== article.seoDescription ||
          !matchesStoredArray(edits.tags, article.tags) ||
          !matchesStoredArray(edits.affiliateProductIds, article.affiliateProductIds))
          throw new ProposalConflict("The proposed update is invalid or changes fields outside the guide text.");
        if (!isSafeBundleSectionUpdate(article.content, edits.content, proposal.reason))
          throw new ProposalConflict("The proposal has unsafe or legacy section boundaries. Reject it and prepare a fresh update.");
        const otherPublishedArticles = await tx.seoArticle.findMany({
          where: { id: { not: article.id }, status: "published" },
          select: { content: true },
        });
        if (
          hasDuplicateSeoArticleContent(
            edits.content,
            otherPublishedArticles.map((other) => other.content),
          )
        ) {
          throw new ProposalConflict("This update duplicates another published article.");
        }
        const updated = await tx.seoArticle.updateMany({
          where: { id: article.id, status: "published", updatedAt: proposal.baseUpdatedAt },
          data: { content: edits.content },
        });
        if (updated.count !== 1)
          throw new ProposalConflict("The published article changed. Create a fresh proposal.");
      }
      await tx.seoPublishingEvent.create({
        data: {
          actorId: admin.id,
          articleId: proposal.articleId,
          action: action === "approve" ? "content_update_approved" : "content_update_rejected",
          detail: proposal.id,
        },
      });
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof ProposalConflict)
      return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[SEO_PROPOSALS] Failed to review", safeErrorType(error));
    return NextResponse.json({ error: "Unable to review the guide update." }, { status: 500 });
  }
}
