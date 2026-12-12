import { NextResponse } from "next/server";
import { blogPostMetadata } from "@/app/blog/blog-metadata";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { canWriteInspirationContent } from "@/lib/inspiration/feature-flags";
import { getRecommendationCategory } from "@/lib/inspiration/recommendation-category";
import { isApprovedAmazonCaUrl, isApprovedAmazonTrackingUrl, isSafeInspirationText } from "@/lib/inspiration/safety";
import { buildCatalogueGuide, isCatalogueGuideRewritten } from "@/lib/seo/catalogue-guide";
import { CATALOGUE_GUIDE_SLOT_PREFIX } from "@/lib/seo/affiliate-products";
import { selectSeoCatalogueProductIds } from "@/lib/seo/catalogue-selection";
import { normalizeSeoTitle } from "@/lib/seo/article-validation";
import { APPROVED_SEO_TOPICS } from "@/lib/seo/topics";
import { isSeoPublishingSchemaReady } from "@/lib/seo/feature-flags";

export const dynamic = "force-dynamic";
class CatalogueChanged extends Error {}
class SettingsUnavailable extends Error {}

export async function POST(request: Request) {
  const admin = await resolveSeoAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!canWriteInspirationContent())
    return NextResponse.json({ error: "Catalogue drafting requires enabled content writes." }, { status: 403 });
  if (!isSeoPublishingSchemaReady())
    return NextResponse.json({ error: "Catalogue drafting is disabled until its database schema is ready." }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 1000) return NextResponse.json({ error: "Request is too large." }, { status: 413 });
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const topicId = value && typeof value === "object" && "topicId" in value ? value.topicId : null;
  const topic = APPROVED_SEO_TOPICS.find((item) => item.id === topicId);
  if (!topic) return NextResponse.json({ error: "Choose an approved topic." }, { status: 400 });

  try {
    const guide = buildCatalogueGuide(topic);
    if (
      Object.prototype.hasOwnProperty.call(blogPostMetadata, topic.id) ||
      Object.values(blogPostMetadata).some((item) => normalizeSeoTitle(item.title) === normalizeSeoTitle(guide.title))
    ) return NextResponse.json({ error: "A matching published guide already exists." }, { status: 409 });
    const productIds = await selectSeoCatalogueProductIds(topic);
    if (!productIds.length)
      return NextResponse.json({ error: "No approved, verified catalogue products match this topic." }, { status: 409 });
    const category =
      getRecommendationCategory(topic.category) ||
      getRecommendationCategory(topic.query) ||
      getRecommendationCategory(topic.titleBrief);
    const result = await prisma.$transaction(async (tx) => {
      const settings = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "seo_publishing_settings" WHERE "id" = ${"default"} FOR UPDATE
      `;
      if (!settings.length) throw new SettingsUnavailable();
      const existing = await tx.seoArticle.findFirst({
        where: {
          status: { not: "failed" },
          OR: [{ topicId: topic.id }, { slug: topic.id }, { title: guide.title }],
        },
        select: { id: true },
      });
      if (existing) return { kind: "duplicate" as const };
      const starters = await tx.seoArticle.findMany({
        where: {
          slotKey: { startsWith: CATALOGUE_GUIDE_SLOT_PREFIX },
          status: { in: ["draft", "approved", "published"] },
        },
        select: { topicId: true, content: true },
      });
      if (starters.some((starter) => {
        const starterTopic = APPROVED_SEO_TOPICS.find((item) => item.id === starter.topicId);
        return !starterTopic || !isCatalogueGuideRewritten(starter.content, starterTopic);
      })) return { kind: "starter-pending" as const };
      const products = await tx.affiliateProduct.findMany({
        where: {
          id: { in: productIds }, category: category || "",
          active: true, editorialStatus: "approved", verificationStatus: "verified",
        },
        select: { name: true, destinationUrl: true, trackingUrl: true },
      });
      if (
        products.length !== productIds.length ||
        products.some((product) =>
          !isSafeInspirationText(product.name) ||
          !isApprovedAmazonCaUrl(product.destinationUrl) ||
          !isApprovedAmazonTrackingUrl(product.trackingUrl),
        )
      ) throw new CatalogueChanged();
      const baseUrl = (process.env.NEXT_PUBLIC_URL || "https://www.quotexbert.com").replace(/\/+$/, "");
      const article = await tx.seoArticle.create({
        data: {
          slotKey: `${CATALOGUE_GUIDE_SLOT_PREFIX}${topic.id}`,
          topicId: topic.id,
          slug: topic.id,
          title: guide.title,
          excerpt: guide.excerpt,
          content: guide.content,
          category: topic.category,
          tags: JSON.stringify(guide.tags),
          seoTitle: guide.seoTitle,
          seoDescription: guide.seoDescription,
          canonicalUrl: `${baseUrl}/blog/${topic.id}`,
          affiliateProductIds: "[]",
          sourceNotes: "[]",
          status: "draft",
          scheduledFor: null,
        },
        select: { id: true, title: true, slug: true },
      });
      await tx.affiliateProductArticle.createMany({
        data: productIds.map((productId) => ({ articleId: article.id, productId })),
      });
      await tx.seoPublishingEvent.create({
        data: {
          articleId: article.id, actorId: admin.id, action: "catalogue_guide_prepared",
          detail: JSON.stringify({ topicId: topic.id, productIds }),
        },
      });
      return { kind: "created" as const, article };
    });
    if (result.kind === "duplicate") return NextResponse.json({ error: "A draft or article already exists for this topic." }, { status: 409 });
    if (result.kind === "starter-pending") return NextResponse.json({ error: "Rewrite or reject the existing catalogue starter before creating another." }, { status: 409 });
    return NextResponse.json({ article: result.article }, { status: 201 });
  } catch (error) {
    if (error instanceof CatalogueChanged)
      return NextResponse.json({ error: "The catalogue changed. Review products and try again." }, { status: 409 });
    if (error instanceof SettingsUnavailable)
      return NextResponse.json({ error: "SEO settings are unavailable. Save settings before preparing a guide." }, { status: 503 });
    if (error && typeof error === "object" && "code" in error && error.code === "P2002")
      return NextResponse.json({ error: "A draft or article already exists for this topic." }, { status: 409 });
    console.error("[SEO_CATALOGUE_GUIDE] Failed to prepare", error instanceof Error ? error.name : "Error");
    return NextResponse.json({ error: "Unable to prepare the buying guide." }, { status: 500 });
  }
}
