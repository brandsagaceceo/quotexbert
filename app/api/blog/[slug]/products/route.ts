import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isInspirationFeedEnabled } from "@/lib/inspiration/feature-flags";
import { isApprovedAmazonCaUrl } from "@/lib/inspiration/safety";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { slug: string } },
) {
  if (!isInspirationFeedEnabled()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  try {
    const products = await prisma.affiliateProduct.findMany({
      where: {
        relatedBlogSlug: params.slug,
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
          isApprovedAmazonCaUrl(product.trackingUrl) &&
          hasAssociateTag(product.trackingUrl),
      ),
      feedPost,
      disclosure: "As an Amazon Associate I earn from qualifying purchases.",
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

function hasAssociateTag(value: string) {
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
