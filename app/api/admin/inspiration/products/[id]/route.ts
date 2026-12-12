import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { canWriteInspirationContent } from "@/lib/inspiration/feature-flags";
import { isApprovedAmazonCaUrl } from "@/lib/inspiration/safety";
import { blogPostMetadata } from "@/app/blog/blog-metadata";
import { CATALOGUE_SELECTION_ACTION, parseCatalogueSelectionMode } from "@/lib/seo/affiliate-products";
import { isSeoPublishingSchemaReady } from "@/lib/seo/feature-flags";

export const dynamic = "force-dynamic";
class SeoCatalogueUnavailable extends Error {}

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  const admin = await resolveSeoAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!canWriteInspirationContent())
    return NextResponse.json(
      {
        error:
          "Product catalog writes require an enabled, isolated environment.",
      },
      { status: 403 },
    );

  try {
    const raw = await request.text();
    if (raw.length > 4000)
      return NextResponse.json(
        { error: "Request is too large." },
        { status: 413 },
      );
    const body = JSON.parse(raw);
    const action = body?.action;
    if (!["approve", "deactivate", "reject"].includes(action)) {
      return NextResponse.json(
        { error: "Unsupported product action." },
        { status: 400 },
      );
    }
    const product = await prisma.affiliateProduct.findUnique({
      where: { id: params.id },
      select: {
        id: true,
        destinationUrl: true,
        trackingUrl: true,
        relatedBlogSlug: true,
        verificationStatus: true,
        editorialStatus: true,
        active: true,
      },
    });
    if (!product)
      return NextResponse.json(
        { error: "Product not found." },
        { status: 404 },
      );

    if (action === "approve") {
      if (
        body.destinationVerified !== true ||
        body.associatesTagVerified !== true ||
        body.imageRightsReviewed !== true ||
        !isApprovedAmazonCaUrl(product.destinationUrl) ||
        !isApprovedAmazonCaUrl(product.trackingUrl) ||
        !hasAmazonAssociateTag(product.trackingUrl)
      ) {
        return NextResponse.json(
          {
            error:
              "Manually verify the Amazon.ca destination, Associates tag and image rights before approval.",
          },
          { status: 400 },
        );
      }
      const blogPublished =
        Object.prototype.hasOwnProperty.call(
          blogPostMetadata,
          product.relatedBlogSlug || "",
        ) ||
        Boolean(
          await prisma.seoArticle.findFirst({
            where: {
              slug: product.relatedBlogSlug || "",
              status: "published",
              publishedAt: { not: null },
            },
            select: { id: true },
          }),
        );
      if (!blogPublished)
        return NextResponse.json(
          {
            error:
              "The linked blog must be published before this product can be approved.",
          },
          { status: 409 },
        );
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const article = product.relatedBlogSlug
        ? await tx.seoArticle.findFirst({
            where: { slug: product.relatedBlogSlug },
            select: { id: true },
          })
        : null;
      if (action === "approve" && article && !isSeoPublishingSchemaReady())
        throw new SeoCatalogueUnavailable();
      const result = await tx.affiliateProduct.update({
        where: { id: product.id },
        data:
          action === "approve"
            ? {
                verificationStatus: "verified",
                editorialStatus: "approved",
                active: true,
                lastVerifiedAt: now,
              }
            : action === "deactivate"
              ? { active: false }
              : { active: false, editorialStatus: "rejected" },
        select: {
          id: true,
          name: true,
          active: true,
          verificationStatus: true,
          editorialStatus: true,
          lastVerifiedAt: true,
        },
      });
      if (action === "approve" && article) {
        await tx.$queryRaw`SELECT "id" FROM "seo_articles" WHERE "id" = ${article.id} FOR UPDATE`;
        const selectionEvent = await tx.seoPublishingEvent.findFirst({
          where: {
            articleId: article.id,
            action: CATALOGUE_SELECTION_ACTION,
            actorId: { not: null },
          },
          select: { detail: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
        if (!selectionEvent || parseCatalogueSelectionMode(selectionEvent.detail) === "automatic") {
          await tx.affiliateProductArticle.upsert({
            where: {
              productId_articleId: {
                productId: product.id,
                articleId: article.id,
              },
            },
            create: { productId: product.id, articleId: article.id },
            update: {},
          });
        }
      }
      await tx.inspirationModerationEvent.create({
        data: {
          moderatorId: admin.id,
          action: `affiliate_product_${action}`,
          note: `Product ${product.id} changed to ${result.editorialStatus}/${result.verificationStatus}.`,
        },
      });
      return result;
    });
    return NextResponse.json({ product: updated });
  } catch (error) {
    if (error instanceof SeoCatalogueUnavailable)
      return NextResponse.json({ error: "Article catalogue approval is disabled until its database schema is ready." }, { status: 503 });
    if (error instanceof SyntaxError)
      return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
    console.error(
      "[AFFILIATE_CATALOG] Failed to update product",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Unable to update the product candidate." },
      { status: 500 },
    );
  }
}

function hasAmazonAssociateTag(value: string): boolean {
  try {
    return Boolean(new URL(value).searchParams.get("tag")?.trim());
  } catch {
    return false;
  }
}

function safeErrorType(error: unknown): string {
  return error instanceof Error &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
}
