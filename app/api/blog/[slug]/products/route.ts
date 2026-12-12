import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isInspirationFeedEnabled } from "@/lib/inspiration/feature-flags";
import {
  isApprovedAmazonCaUrl,
  isApprovedAmazonTrackingUrl,
  reviewedInspirationImageWhere,
  safeInspirationText,
} from "@/lib/inspiration/safety";
import { AMAZON_ASSOCIATE_DISCLOSURE } from "@/lib/inspiration/constants";
import { getRecommendationCategory } from "@/lib/inspiration/recommendation-category";
import { isSeoPublishingSchemaReady } from "@/lib/seo/feature-flags";
import { blogPostMetadata } from "@/app/blog/blog-metadata";
import {
  CATALOGUE_SELECTION_ACTION,
  parseCatalogueSelectionMode,
} from "@/lib/seo/affiliate-products";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { slug: string } },
) {
  if (!isInspirationFeedEnabled()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  try {
    const staticArticle = Object.prototype.hasOwnProperty.call(
      blogPostMetadata,
      params.slug,
    )
      ? blogPostMetadata[params.slug]
      : null;
    const article = staticArticle
      ? null
      : await prisma.seoArticle.findFirst({
          where: {
            slug: params.slug,
            status: "published",
            publishedAt: { not: null },
          },
          select: {
            id: true,
            category: true,
            title: true,
            affiliateProducts: { select: { productId: true } },
          },
        });
    if (!staticArticle && !article)
      return NextResponse.json(
        { error: "Article not found." },
        { status: 404 },
      );
    if (article && !isSeoPublishingSchemaReady())
      return NextResponse.json(
        { error: "Article product recommendations are unavailable until their database schema is ready." },
        { status: 503 },
      );
    const category =
      getRecommendationCategory(
        staticArticle?.category || article?.category || "",
      ) ||
      getRecommendationCategory(staticArticle?.title || article?.title || "");
    const selectedIds =
      article?.affiliateProducts.map((item) => item.productId) || [];
    const selectionEvent = article
      ? await prisma.seoPublishingEvent.findFirst({
          where: {
            articleId: article.id,
            action: CATALOGUE_SELECTION_ACTION,
            actorId: { not: null },
          },
          select: { detail: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        })
      : null;
    const manualSelection = selectionEvent
      ? parseCatalogueSelectionMode(selectionEvent.detail) === "manual"
      : false;
    const productSelect = {
      id: true,
      name: true,
      merchant: true,
      category: true,
      description: true,
      destinationUrl: true,
      trackingUrl: true,
    } as const;
    const eligibility = {
      active: true,
      editorialStatus: "approved",
      verificationStatus: "verified",
    };
    const selectedProducts = selectedIds.length
      ? await prisma.affiliateProduct.findMany({
          where: { ...eligibility, id: { in: selectedIds } },
          orderBy: { name: "asc" },
          take: 10,
          select: productSelect,
        })
      : [];
    const products = manualSelection
      ? []
      : await prisma.affiliateProduct.findMany({
          where: {
            OR: [
              { relatedBlogSlug: params.slug },
              ...(category ? [{ category }] : []),
            ],
            ...eligibility,
          },
          orderBy: { name: "asc" },
          take: 10,
          select: productSelect,
        });
    const feedPost = isInspirationFeedEnabled()
      ? await prisma.inspirationPost.findFirst({
          where: {
            relatedBlogSlug: params.slug,
            status: "published",
            publishedAt: { not: null },
            ...reviewedInspirationImageWhere,
          },
          orderBy: { publishedAt: "desc" },
          select: { slug: true, title: true },
        })
      : null;
    return NextResponse.json({
      products: [...selectedProducts, ...products]
        .filter(
          (product, index, list) =>
            list.findIndex((candidate) => candidate.id === product.id) ===
              index &&
            isApprovedAmazonCaUrl(product.destinationUrl) &&
            isApprovedAmazonTrackingUrl(product.trackingUrl),
        )
        .slice(0, 10),
      feedPost: feedPost
        ? {
            ...feedPost,
            title: safeInspirationText(
              feedPost.title,
              "Renovation inspiration",
            ),
          }
        : null,
      disclosure: AMAZON_ASSOCIATE_DISCLOSURE,
    });
  } catch (error) {
    console.error(
      "[BLOG_PRODUCTS] Failed to load approved recommendations",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Related product recommendations are unavailable." },
      { status: 500 },
    );
  }
}

function safeErrorType(error: unknown) {
  return error instanceof Error &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
}
