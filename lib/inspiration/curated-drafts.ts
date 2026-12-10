import { blogPostMetadata } from "@/app/blog/blog-metadata";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { INSPIRATION_CATEGORIES } from "@/lib/inspiration/constants";
import { AMAZON_ASSOCIATE_DISCLOSURE } from "@/lib/inspiration/constants";
import { canWriteInspirationContent } from "@/lib/inspiration/feature-flags";
import {
  isApprovedAmazonCaUrl,
  isApprovedAmazonTrackingUrl,
  isSafeInspirationText,
} from "@/lib/inspiration/safety";
import { isSeoPublicationDay, isSeoWeeklySchedule } from "@/lib/seo/publication-schedule";

export function isInspirationDraftSchedule(value: unknown): value is 3 | 4 | 5 | 7 {
  return value === 7 || isSeoWeeklySchedule(value);
}

export function isCuratedInspirationDraftingEnabled(): boolean {
  if (
    !canWriteInspirationContent() ||
    process.env.INSPIRATION_DRAFT_AUTOMATION_ENABLED !== "true"
  )
    return false;
  return (
    process.env.VERCEL_ENV !== "production" ||
    process.env.INSPIRATION_DRAFT_AUTOMATION_LIVE_APPROVED === "true"
  );
}

export async function createCuratedInspirationDraft(now = new Date()) {
  if (process.env.INSPIRATION_CONFIGURED_DRAFT_SCHEDULE_ENABLED === "true") {
    const settings = await prisma.seoPublishingSettings.findUnique({
      where: { id: "default" },
      select: { inspirationDraftDays: true },
    });
    if (!settings)
      throw new Error("INSPIRATION_DRAFT_SCHEDULE_UNAVAILABLE");
    const draftDays = settings.inspirationDraftDays ?? 7;
    if (!isInspirationDraftSchedule(draftDays))
      throw new Error("INSPIRATION_DRAFT_SCHEDULE_UNAVAILABLE");
    if (draftDays !== 7 && !isSeoPublicationDay(now, draftDays))
      return { kind: "outside-schedule" as const };
  }
  const key = `curated-inspiration-v1-${now.toISOString().slice(0, 10)}`;
  try {
    return await prisma.$transaction(
      (tx) => createCuratedDraftWithLock(tx, now, key),
      { timeout: 20_000 },
    );
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      const duplicate = await prisma.inspirationContentBundle.findUnique({
        where: { idempotencyKey: key },
        select: { id: true },
      });
      if (duplicate) return { kind: "already-created" as const };
    }
    throw error;
  }
}

async function createCuratedDraftWithLock(
  tx: Prisma.TransactionClient,
  now: Date,
  key: string,
) {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${"QuoteXbert"}), hashtext(${"curated-inspiration-v1"}))`;
  const existing = await tx.inspirationContentBundle.findUnique({
    where: { idempotencyKey: key },
    select: { id: true },
  });
  if (existing) return { kind: "already-created" as const };

  const products = await tx.affiliateProduct.findMany({
    where: {
      active: true,
      editorialStatus: "approved",
      verificationStatus: "verified",
      relatedBlogSlug: { not: null },
    },
    select: {
      id: true,
      name: true,
      category: true,
      description: true,
      destinationUrl: true,
      trackingUrl: true,
      relatedBlogSlug: true,
    },
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take: 100,
  });
  const recent = await tx.inspirationContentBundle.findMany({
    where: {
      productId: { in: products.map((product) => product.id) },
      createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) },
    },
    select: { productId: true },
  });
  const recentlyFeatured = new Set(recent.map((item) => item.productId));
  for (const product of products) {
    const category = INSPIRATION_CATEGORIES.find(
      (item) => item.id === product.category,
    );
    if (
      !category ||
      !product.relatedBlogSlug ||
      recentlyFeatured.has(product.id) ||
      !isApprovedAmazonCaUrl(product.destinationUrl) ||
      !isApprovedAmazonTrackingUrl(product.trackingUrl) ||
      !isSafeInspirationText(product.name) ||
      !isSafeInspirationText(product.description)
    )
      continue;
    const staticBlog = Object.prototype.hasOwnProperty.call(
      blogPostMetadata,
      product.relatedBlogSlug,
    );
    const article = staticBlog
      ? null
      : await tx.seoArticle.findFirst({
          where: {
            slug: product.relatedBlogSlug,
            status: "published",
            publishedAt: { not: null },
          },
          select: { id: true },
        });
    if (!staticBlog && !article) continue;

    const caption = `Explore ${product.name} for your renovation planning. ${product.description.slice(0, 650)} Review the related guide and check current product details before deciding.`;
    const articleUpdateDraft = `## Product considerations\n\n${product.name}: ${product.description.slice(0, 650)}\n\nCheck current product details and suitability for your project before buying.\n\n${AMAZON_ASSOCIATE_DISCLOSURE}`;
    const duplicateContent = await tx.inspirationContentBundle.findFirst({
      where: { discoverySource: "curated_catalog", caption, articleUpdateDraft },
      select: { id: true },
    });
    if (duplicateContent) continue;
    const shareTitle = product.name.slice(0, 120);
    const shareDescription = product.description.slice(0, 500);
    const imageAlt = `Original renovation idea for ${category.label.toLowerCase()}`;
    const imagePrompt = `Create an original renovation scene inspired by ${category.label.toLowerCase()}. Do not include logos, text, people, QR codes, contact information or product photography.`;
    if (
      ![caption, articleUpdateDraft, shareTitle, shareDescription, imageAlt, imagePrompt].every(
        isSafeInspirationText,
      )
    )
      continue;
    await tx.inspirationContentBundle.create({
        data: {
          idempotencyKey: key,
          productId: product.id,
          articleId: article?.id ?? null,
          relatedBlogSlug: product.relatedBlogSlug,
          status: "pending_review",
          caption,
          articleUpdateDraft,
          imagePrompt,
          imageAlt,
          shareTitle,
          shareDescription,
          discoverySource: "curated_catalog",
        },
      });
    return { kind: "created" as const };
  }
  return { kind: "no-eligible-product" as const };
}
