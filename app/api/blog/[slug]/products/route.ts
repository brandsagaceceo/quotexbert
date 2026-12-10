import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isInspirationFeedEnabled } from "@/lib/inspiration/feature-flags";
import {
  isApprovedAmazonCaUrl,
  isApprovedAmazonTrackingUrl,
} from "@/lib/inspiration/safety";
import { AMAZON_ASSOCIATE_DISCLOSURE } from "@/lib/inspiration/constants";
import { getRecommendationCategory } from "@/lib/inspiration/recommendation-category";
import { blogPostMetadata } from "@/app/blog/blog-metadata";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { slug: string } },
) {
  if (!isInspirationFeedEnabled()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  try {
    const staticArticle = Object.prototype.hasOwnProperty.call(blogPostMetadata, params.slug)
      ? blogPostMetadata[params.slug]
      : null;
    const article = staticArticle
      ? null
      : await prisma.seoArticle.findFirst({
          where: { slug: params.slug, status: "published", publishedAt: { not: null } },
          select: { category: true },
        });
    if (!staticArticle && !article)
      return NextResponse.json({ error: "Article not found." }, { status: 404 });
    const category = getRecommendationCategory(staticArticle?.category || article?.category || "");
    const products = await prisma.affiliateProduct.findMany({
      where: {
        OR: [
          { relatedBlogSlug: params.slug },
          ...(category ? [{ category }] : []),
        ],
        active: true,
        editorialStatus: "approved",
        verificationStatus: "verified",
      },
      orderBy: { name: "asc" },
      take: 10,
      select: {
        id: true,
        name: true,
        merchant: true,
        category: true,
        description: true,
        destinationUrl: true,
        trackingUrl: true,
      },
    });
    const feedPost = isInspirationFeedEnabled()
      ? await prisma.inspirationPost.findFirst({
          where: {
            relatedBlogSlug: params.slug,
            status: "published",
            publishedAt: { not: null },
          },
          orderBy: { publishedAt: "desc" },
          select: { slug: true, title: true },
        })
      : null;
    return NextResponse.json({
      products: products.filter(
        (product) =>
          isApprovedAmazonCaUrl(product.destinationUrl) &&
          isApprovedAmazonTrackingUrl(product.trackingUrl),
      ),
      feedPost,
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
