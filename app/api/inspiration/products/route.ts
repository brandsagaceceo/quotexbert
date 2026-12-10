import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  INSPIRATION_CATEGORIES,
  AMAZON_ASSOCIATE_DISCLOSURE,
} from "@/lib/inspiration/constants";
import { isInspirationFeedEnabled } from "@/lib/inspiration/feature-flags";
import {
  isApprovedAmazonCaUrl,
  isApprovedAmazonTrackingUrl,
} from "@/lib/inspiration/safety";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isInspirationFeedEnabled())
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  const category = new URL(request.url).searchParams.get("category");
  if (
    !category ||
    !INSPIRATION_CATEGORIES.some((item) => item.id === category)
  ) {
    return NextResponse.json(
      { error: "Unsupported renovation category." },
      { status: 400 },
    );
  }
  try {
    const products = await prisma.affiliateProduct.findMany({
      where: {
        category,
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
    return NextResponse.json(
      {
        products: products.filter(
          (product) =>
            isApprovedAmazonCaUrl(product.destinationUrl) &&
            isApprovedAmazonTrackingUrl(product.trackingUrl),
        ),
        feedPost: null,
        disclosure: AMAZON_ASSOCIATE_DISCLOSURE,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error(
      "[INSPIRATION_PRODUCTS] Failed to load approved products",
      error instanceof Error ? error.name : "Error",
    );
    return NextResponse.json(
      { error: "Product recommendations are unavailable." },
      { status: 500 },
    );
  }
}
