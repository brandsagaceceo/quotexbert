import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { canWriteInspirationContent } from "@/lib/inspiration/feature-flags";
import {
  isApprovedAmazonCaUrl,
  isSafeInspirationText,
} from "@/lib/inspiration/safety";
import { blogPostMetadata } from "@/app/blog/blog-metadata";
import { buildAmazonCanadaProductLink } from "@/lib/inspiration/amazon-associates";
import { areAmazonSettingsReady } from "@/lib/seo/feature-flags";

export const dynamic = "force-dynamic";
const ASIN_PATTERN = /^[A-Z0-9]{10}$/;
const CATEGORY_PATTERN = /^[a-z0-9-]{2,80}$/;

export async function GET() {
  if (!(await resolveSeoAdmin()))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const products = await prisma.affiliateProduct.findMany({
      orderBy: [{ editorialStatus: "asc" }, { updatedAt: "desc" }],
      take: 100,
    });
    return NextResponse.json({ products });
  } catch (error) {
    console.error(
      "[AFFILIATE_CATALOG] Failed to list products",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Unable to load the approved product catalog." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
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
    if (raw.length > 8000)
      return NextResponse.json(
        { error: "Request is too large." },
        { status: 413 },
      );
    const body = JSON.parse(raw);
    const asin =
      typeof body.asin === "string" && body.asin.trim()
        ? body.asin.trim().toUpperCase()
        : null;
    const productIdentifier =
      typeof body.productIdentifier === "string"
        ? body.productIdentifier.trim().toLowerCase()
        : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const category =
      typeof body.category === "string"
        ? body.category.trim().toLowerCase()
        : "";
    const destinationUrl =
      typeof body.destinationUrl === "string" ? body.destinationUrl.trim() : "";
    let trackingUrl =
      typeof body.trackingUrl === "string" ? body.trackingUrl.trim() : "";
    if (!trackingUrl && body.useConfiguredTag === "on") {
      if (!areAmazonSettingsReady())
        return NextResponse.json({ error: "Configured Amazon settings are unavailable until their database schema is ready. Provide an approved tagged link instead." }, { status: 503 });
      const settings = await prisma.seoPublishingSettings.findUnique({
        where: { id: "default" },
        select: { amazonCanadaTag: true },
      });
      trackingUrl = settings?.amazonCanadaTag
        ? buildAmazonCanadaProductLink(destinationUrl, settings.amazonCanadaTag) || ""
        : "";
    }
    const description =
      typeof body.description === "string" ? body.description.trim() : "";
    const relatedBlogSlug =
      typeof body.relatedBlogSlug === "string"
        ? body.relatedBlogSlug.trim()
        : "";
    const imageRightsSource =
      typeof body.imageRightsSource === "string"
        ? body.imageRightsSource.trim().slice(0, 250)
        : "";

    if (
      !productIdentifier ||
      !/^[a-z0-9][a-z0-9:-]{2,100}$/.test(productIdentifier) ||
      (asin && !ASIN_PATTERN.test(asin)) ||
      !name ||
      name.length > 180 ||
      !isSafeInspirationText(name) ||
      !CATEGORY_PATTERN.test(category) ||
      !isSafeInspirationText(description) ||
      description.length < 30 ||
      description.length > 3000 ||
      !isApprovedAmazonCaUrl(destinationUrl) ||
      !isApprovedAmazonCaUrl(trackingUrl) ||
      !hasAmazonAssociateTag(trackingUrl) ||
      !relatedBlogSlug ||
      !/^[a-z0-9][a-z0-9-]{0,100}$/.test(relatedBlogSlug) ||
      !imageRightsSource
    ) {
      return NextResponse.json(
        {
          error:
            "Provide verified Amazon.ca links, a real identifier, a useful description, image-rights/source information, and a related blog slug.",
        },
        { status: 400 },
      );
    }

    const blog = await findPublishedBlog(relatedBlogSlug);
    if (!blog)
      return NextResponse.json(
        { error: "The related blog must already be published." },
        { status: 409 },
      );

    const product = await prisma.affiliateProduct.create({
      data: {
        productIdentifier,
        asin,
        name,
        merchant: "Amazon.ca",
        category,
        destinationUrl,
        trackingUrl,
        description,
        relatedBlogSlug,
        imageRightsSource,
        verificationStatus: "unverified",
        editorialStatus: "pending",
        active: false,
      },
      select: {
        id: true,
        productIdentifier: true,
        name: true,
        verificationStatus: true,
        editorialStatus: true,
        active: true,
      },
    });
    await prisma.inspirationModerationEvent.create({
      data: {
        moderatorId: admin.id,
        action: "affiliate_product_created",
        note: `Product candidate ${product.id} entered the manual approval queue.`,
      },
    });
    return NextResponse.json(
      {
        product,
        message:
          "Product candidate saved as inactive. Verify the destination, Associates tag, editorial value and image rights before approval.",
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof SyntaxError)
      return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
    if (isUniqueConstraintError(error))
      return NextResponse.json(
        { error: "That product identifier or ASIN is already in the catalog." },
        { status: 409 },
      );
    console.error(
      "[AFFILIATE_CATALOG] Failed to create candidate",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Unable to save the product candidate." },
      { status: 500 },
    );
  }
}

async function findPublishedBlog(slug: string): Promise<boolean> {
  if (Object.prototype.hasOwnProperty.call(blogPostMetadata, slug)) return true;
  return Boolean(
    await prisma.seoArticle.findFirst({
      where: { slug, status: "published", publishedAt: { not: null } },
      select: { id: true },
    }),
  );
}

function hasAmazonAssociateTag(value: string): boolean {
  try {
    const url = new URL(value);
    return Boolean(url.searchParams.get("tag")?.trim());
  } catch {
    return false;
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002",
  );
}

function safeErrorType(error: unknown): string {
  return error instanceof Error &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
}
