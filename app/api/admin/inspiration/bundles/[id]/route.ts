import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canWriteInspirationContent } from "@/lib/inspiration/feature-flags";
import { isSafeInspirationText, isApprovedAmazonCaUrl } from "@/lib/inspiration/safety";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { parseSeoArticleEdits } from "@/lib/seo/article-validation";
import { APPROVED_SEO_TOPICS } from "@/lib/seo/topics";
import { replaceBundleSection } from "@/lib/seo/bundle-sections";
import { areSeoContentProposalsReady } from "@/lib/seo/feature-flags";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const admin = await resolveSeoAdmin();
  if (!admin)
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!canWriteInspirationContent())
    return NextResponse.json(
      { error: "Bundle edits require an enabled, isolated environment." },
      { status: 403 },
    );

  try {
    const raw = await request.text();
    if (raw.length > 50_000)
      return NextResponse.json({ error: "Request is too large." }, { status: 413 });

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
    }
    if (!isRecord(body))
      return NextResponse.json({ error: "Invalid bundle fields." }, { status: 400 });

    const fields = readBundleFields(body);
    if (!fields)
      return NextResponse.json(
        { error: "Provide valid, safe bundle text and a future publication time." },
        { status: 400 },
      );

    const bundle = await prisma.inspirationContentBundle.findUnique({
      where: { id: params.id },
      select: {
        id: true,
        status: true,
        productId: true,
        articleId: true,
        caption: true,
        articleUpdateDraft: true,
        imagePrompt: true,
        imageAlt: true,
        shareTitle: true,
        shareDescription: true,
        scheduledFor: true,
        product: {
          select: {
            id: true,
            name: true,
            description: true,
            destinationUrl: true,
            trackingUrl: true,
            verificationStatus: true,
            editorialStatus: true,
            active: true,
          },
        },
        article: {
          select: {
            id: true,
            topicId: true,
            status: true,
            updatedAt: true,
            title: true,
            excerpt: true,
            content: true,
            seoTitle: true,
            seoDescription: true,
            tags: true,
            affiliateProductIds: true,
          },
        },
      },
    });
    if (!bundle)
      return NextResponse.json({ error: "Bundle not found." }, { status: 404 });
    if (bundle.status !== "pending_review")
      return NextResponse.json(
        { error: "Only pending bundles can be edited." },
        { status: 409 },
      );

    const productEdit = readProductEdit(body, bundle.product);
    if (productEdit === false)
      return NextResponse.json(
        {
          error:
            "Product edits require a valid Amazon.ca destination, tagged Associates URL, and safe verified product details.",
        },
        { status: 400 },
      );

    let proposal:
      | {
          articleId: string;
          baseUpdatedAt: Date;
          proposedData: NonNullable<ReturnType<typeof parseSeoArticleEdits>> & { baseContent: string };
          reason: string;
        }
      | null = null;
    if (
      fields.articleUpdateDraft.trim() &&
      bundle.article &&
      bundle.article.status === "published"
    ) {
      if (!areSeoContentProposalsReady())
        return NextResponse.json({ error: "Guide update proposals are disabled until their database schema is ready." }, { status: 503 });
      const topic = APPROVED_SEO_TOPICS.find(
        (item) => item.id === bundle.article?.topicId,
      );
      if (!topic)
        return NextResponse.json(
          { error: "The linked article topic is not approved in Blog Studio." },
          { status: 409 },
        );
      const articleContent = replaceBundleSection(
        bundle.article.content,
        bundle.id,
        fields.articleUpdateDraft,
      );
      if (articleContent === null)
        return NextResponse.json(
          { error: "The existing bundle section has no safe boundaries. Review the published article before preparing another update." },
          { status: 409 },
        );
      if (articleContent === bundle.article.content)
        return NextResponse.json(
          { error: "This guide already contains the same bundle update." },
          { status: 409 },
        );
      const edits = parseSeoArticleEdits(
        {
          title: bundle.article.title,
          excerpt: bundle.article.excerpt,
          content: articleContent,
          seoTitle: bundle.article.seoTitle,
          seoDescription: bundle.article.seoDescription,
          tags: parseStringArray(bundle.article.tags),
          affiliateProductIds: parseStringArray(
            bundle.article.affiliateProductIds,
          ),
        },
        topic,
      );
      if (!edits)
        return NextResponse.json(
          {
            error:
              "The proposed guide update does not pass Blog Studio validation. Edit the draft and try again.",
          },
          { status: 400 },
        );
      proposal = {
        articleId: bundle.article.id,
        baseUpdatedAt: bundle.article.updatedAt,
        proposedData: { ...edits, baseContent: bundle.article.content },
        reason: `Inspiration bundle ${bundle.id} editorial update`,
      };
    }

    const result = await prisma.$transaction(async (tx) => {
      let productNeedsReapproval = false;
      if (productEdit && bundle.product) {
        productNeedsReapproval =
          productEdit.name !== bundle.product.name ||
          productEdit.description !== bundle.product.description ||
          productEdit.destinationUrl !== bundle.product.destinationUrl ||
          productEdit.trackingUrl !== bundle.product.trackingUrl;
        if (productNeedsReapproval) {
          await tx.affiliateProduct.update({
            where: { id: bundle.product.id },
            data: {
              name: productEdit.name,
              description: productEdit.description,
              destinationUrl: productEdit.destinationUrl,
              trackingUrl: productEdit.trackingUrl,
              verificationStatus: "pending",
              editorialStatus: "pending",
              active: false,
              lastVerifiedAt: null,
            },
          });
          await tx.inspirationModerationEvent.create({
            data: {
              moderatorId: admin.id,
              action: "affiliate_product_edited",
              note: `Product ${bundle.product.id} changed and requires renewed verification.`,
            },
          });
        }
      }

      let proposalId: string | null = null;
      if (proposal) {
        const sameBundleProposal =
          await tx.seoContentUpdateProposal.findFirst({
            where: {
              articleId: proposal.articleId,
              status: "pending",
              reason: proposal.reason,
            },
            select: { id: true, updatedAt: true },
          });
        const otherPendingProposal =
          await tx.seoContentUpdateProposal.findFirst({
            where: {
              articleId: proposal.articleId,
              status: "pending",
              reason: { not: proposal.reason },
            },
            select: { id: true },
          });
        if (otherPendingProposal)
          throw new PendingArticleProposalError();

        if (sameBundleProposal) {
          const updated = await tx.seoContentUpdateProposal.updateMany({
            where: {
              id: sameBundleProposal.id,
              status: "pending",
              updatedAt: sameBundleProposal.updatedAt,
            },
            data: {
              baseUpdatedAt: proposal.baseUpdatedAt,
              proposedData: proposal.proposedData,
            },
          });
          if (updated.count !== 1) throw new PendingArticleProposalError();
          proposalId = sameBundleProposal.id;
        } else {
          const savedProposal = await tx.seoContentUpdateProposal.create({
            data: {
              articleId: proposal.articleId,
              baseUpdatedAt: proposal.baseUpdatedAt,
              proposedData: proposal.proposedData,
              reason: proposal.reason,
              proposedBy: admin.id,
            },
            select: { id: true },
          });
          proposalId = savedProposal.id;
        }
        if (!sameBundleProposal) {
          await tx.seoPublishingEvent.create({
            data: {
              actorId: admin.id,
              articleId: proposal.articleId,
              action: "content_update_proposed",
              detail: proposalId,
            },
          });
        }
      }

      const updatedBundle = await tx.inspirationContentBundle.update({
        where: { id: bundle.id },
        data: {
          caption: fields.caption,
          articleUpdateDraft: fields.articleUpdateDraft,
          imagePrompt: fields.imagePrompt,
          imageAlt: fields.imageAlt,
          shareTitle: fields.shareTitle,
          shareDescription: fields.shareDescription,
          scheduledFor: fields.scheduledFor,
        },
        select: { id: true, scheduledFor: true },
      });
      return { bundle: updatedBundle, proposalId, productNeedsReapproval };
    });

    return NextResponse.json({
      ...result,
      message: result.proposalId
        ? "Bundle saved and a guide update was sent to Blog Studio for approval."
        : "Bundle saved. The image brief is still a task, not a finished image.",
    });
  } catch (error) {
    if (error instanceof PendingArticleProposalError)
      return NextResponse.json(
        {
          error:
            "The pending Blog Studio update changed or another update already exists. Refresh and review it before saving.",
        },
        { status: 409 },
      );
    console.error(
      "[INSPIRATION_ADMIN] Failed to update bundle",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Unable to save the inspiration bundle." },
      { status: 500 },
    );
  }
}

function readBundleFields(body: Record<string, unknown>) {
  const fields = [
    ["caption", 1800],
    ["articleUpdateDraft", 30000],
    ["imagePrompt", 3000],
    ["imageAlt", 220],
    ["shareTitle", 120],
    ["shareDescription", 500],
  ] as const;
  const result: Record<(typeof fields)[number][0], string> = {
    caption: "",
    articleUpdateDraft: "",
    imagePrompt: "",
    imageAlt: "",
    shareTitle: "",
    shareDescription: "",
  };
  for (const [field, maxLength] of fields) {
    const value = body[field];
    if (typeof value !== "string" || value.length > maxLength) return null;
    if (value && !isSafeInspirationText(value)) return null;
    result[field] = value.trim();
  }
  const scheduledFor =
    typeof body.scheduledFor === "string" && body.scheduledFor
      ? new Date(body.scheduledFor)
      : null;
  if (
    scheduledFor &&
    (!Number.isFinite(scheduledFor.getTime()) ||
      scheduledFor.getTime() < Date.now() + 5 * 60_000 ||
      scheduledFor.getTime() > Date.now() + 90 * 24 * 60 * 60_000)
  )
    return null;
  return { ...result, scheduledFor };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function readProductEdit(
  body: Record<string, unknown>,
  product: {
    name: string;
    description: string;
    destinationUrl: string;
    trackingUrl: string;
  } | null,
) {
  if (!product || !("product" in body)) return null;
  const value = body.product;
  if (!value || typeof value !== "object") return false;
  const edit = value as Record<string, unknown>;
  const name = typeof edit.name === "string" ? edit.name.trim() : "";
  const description =
    typeof edit.description === "string" ? edit.description.trim() : "";
  const destinationUrl =
    typeof edit.destinationUrl === "string" ? edit.destinationUrl.trim() : "";
  const trackingUrl =
    typeof edit.trackingUrl === "string" ? edit.trackingUrl.trim() : "";
  if (
    name.length < 3 ||
    name.length > 180 ||
    description.length < 30 ||
    description.length > 3000 ||
    !isSafeInspirationText(name) ||
    !isSafeInspirationText(description) ||
    !isApprovedAmazonCaUrl(destinationUrl) ||
    !isApprovedAmazonCaUrl(trackingUrl) ||
    !hasAmazonAssociateTag(trackingUrl)
  )
    return false;
  return {
    name,
    description,
    destinationUrl,
    trackingUrl,
  };
}

function parseStringArray(value: string) {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) &&
      parsed.every((item) => typeof item === "string")
      ? parsed
      : [];
  } catch {
    return [];
  }
}

function hasAmazonAssociateTag(value: string) {
  try {
    return Boolean(new URL(value).searchParams.get("tag")?.trim());
  } catch {
    return false;
  }
}

function safeErrorType(error: unknown) {
  return error instanceof Error &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
}

class PendingArticleProposalError extends Error {}
