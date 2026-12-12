import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { canWriteInspirationContent, isInspirationFeedEnabled } from "@/lib/inspiration/feature-flags";
import { getRecommendationCategory } from "@/lib/inspiration/recommendation-category";
import { isApprovedAmazonCaUrl, isApprovedAmazonTrackingUrl, isSafeInspirationText } from "@/lib/inspiration/safety";
import { CATALOGUE_SELECTION_ACTION, parseCatalogueSelectionMode } from "@/lib/seo/affiliate-products";
import { isSeoPublishingSchemaReady } from "@/lib/seo/feature-flags";

export const dynamic = "force-dynamic";

interface Product {
  id: string;
  name: string;
  category: string;
  relatedBlogSlug: string | null;
  active: boolean;
  editorialStatus: string;
  verificationStatus: string;
  destinationUrl: string;
  trackingUrl: string;
}

const productSelect = {
  id: true, name: true, category: true, relatedBlogSlug: true, active: true,
  editorialStatus: true, verificationStatus: true, destinationUrl: true, trackingUrl: true,
} as const;

function eligible(product: Product, category: string | null, slug: string): boolean {
  return product.active && product.editorialStatus === "approved" &&
    product.verificationStatus === "verified" &&
    (product.category === category || product.relatedBlogSlug === slug) &&
    isSafeInspirationText(product.name) &&
    isApprovedAmazonCaUrl(product.destinationUrl) &&
    isApprovedAmazonTrackingUrl(product.trackingUrl);
}

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  if (!(await resolveSeoAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!isInspirationFeedEnabled()) return NextResponse.json({ error: "Catalogue is disabled." }, { status: 503 });
  if (!isSeoPublishingSchemaReady()) return NextResponse.json({ error: "Article catalogue settings are disabled until their database schema is ready." }, { status: 503 });
  try {
    const article = await prisma.seoArticle.findUnique({
      where: { id: params.id },
      select: {
        id: true, slug: true, title: true, category: true, status: true,
        affiliateProducts: { select: { product: { select: productSelect } } },
      },
    });
    if (!article) return NextResponse.json({ error: "Article not found." }, { status: 404 });
    const category = getRecommendationCategory(article.category) || getRecommendationCategory(article.title);
    const candidates = await prisma.affiliateProduct.findMany({
      where: {
        active: true, editorialStatus: "approved", verificationStatus: "verified",
        OR: [{ relatedBlogSlug: article.slug }, ...(category ? [{ category }] : [])],
      },
      select: productSelect,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 100,
    });
    const selectionEvent = await prisma.seoPublishingEvent.findFirst({
      where: { articleId: article.id, action: CATALOGUE_SELECTION_ACTION, actorId: { not: null } },
      select: { detail: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const selected = article.affiliateProducts.map((item) => item.product);
    const products = [...selected, ...candidates]
      .filter((product, index, list) => list.findIndex((item) => item.id === product.id) === index)
      .map((product) => ({
        id: product.id,
        name: product.name,
        category: product.category,
        eligible: eligible(product, category, article.slug),
      }))
      .filter((product) => product.eligible || selected.some((item) => item.id === product.id));
    return NextResponse.json({
      mode: selectionEvent ? parseCatalogueSelectionMode(selectionEvent.detail) : "automatic",
      selectedIds: selected.map((product) => product.id),
      products,
      status: article.status,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[SEO_CATALOGUE] Failed to load", error instanceof Error ? error.name : "Error");
    return NextResponse.json({ error: "Unable to load article recommendations." }, { status: 500 });
  }
}

class InvalidSelection extends Error {}

export async function PUT(request: Request, { params }: { params: { id: string } }) {
  const admin = await resolveSeoAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!canWriteInspirationContent())
    return NextResponse.json({ error: "Catalogue changes require enabled content writes." }, { status: 403 });
  if (!isSeoPublishingSchemaReady()) return NextResponse.json({ error: "Article catalogue settings are disabled until their database schema is ready." }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 2000) return NextResponse.json({ error: "Request is too large." }, { status: 413 });
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (
    !value || typeof value !== "object" || !("mode" in value) ||
    (value.mode !== "manual" && value.mode !== "automatic") ||
    !("productIds" in value) || !Array.isArray(value.productIds) ||
    value.productIds.length > 10 ||
    !value.productIds.every((id: unknown) => typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id)) ||
    new Set(value.productIds).size !== value.productIds.length ||
    (value.mode === "automatic" && value.productIds.length !== 0)
  ) return NextResponse.json({ error: "Provide a valid recommendation mode and product selection." }, { status: 400 });
  const mode = value.mode;
  const ids: string[] = value.productIds;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const article = await tx.seoArticle.findUnique({
        where: { id: params.id },
        select: { id: true, slug: true, title: true, category: true, status: true, updatedAt: true },
      });
      if (!article) return "not-found";
      if (article.status !== "draft" && article.status !== "approved") return "conflict";
      const updated = await tx.seoArticle.updateMany({
        where: { id: article.id, status: article.status, updatedAt: article.updatedAt },
        data: { status: "draft", approvedAt: null },
      });
      if (updated.count !== 1) return "conflict";
      const category = getRecommendationCategory(article.category) || getRecommendationCategory(article.title);
      const products = await tx.affiliateProduct.findMany({ where: { id: { in: ids } }, select: productSelect });
      if (products.length !== ids.length || products.some((product) => !eligible(product, category, article.slug)))
        throw new InvalidSelection();
      const previous = await tx.seoPublishingEvent.findFirst({
        where: { articleId: article.id, action: CATALOGUE_SELECTION_ACTION, actorId: { not: null } },
        select: { createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      await tx.affiliateProductArticle.deleteMany({ where: { articleId: article.id } });
      if (ids.length) await tx.affiliateProductArticle.createMany({
        data: ids.map((productId) => ({ articleId: article.id, productId })),
      });
      await tx.seoPublishingEvent.create({
        data: {
          articleId: article.id, actorId: admin.id, action: CATALOGUE_SELECTION_ACTION,
          detail: JSON.stringify({ mode, productIds: ids }),
          createdAt: new Date(Math.max(Date.now(), (previous?.createdAt.getTime() ?? 0) + 1)),
        },
      });
      return "saved";
    });
    if (result === "not-found") return NextResponse.json({ error: "Article not found." }, { status: 404 });
    if (result === "conflict") return NextResponse.json({ error: "Only an unchanged draft or approved article can be updated." }, { status: 409 });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof InvalidSelection)
      return NextResponse.json({ error: "Select only currently approved and relevant catalogue products." }, { status: 400 });
    console.error("[SEO_CATALOGUE] Failed to save", error instanceof Error ? error.name : "Error");
    return NextResponse.json({ error: "Unable to save article recommendations." }, { status: 500 });
  }
}
