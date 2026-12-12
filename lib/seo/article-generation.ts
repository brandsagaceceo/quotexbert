import { blogPostMetadata } from "@/app/blog/blog-metadata";
import {
  getSeoDraftingClient,
  OPENAI_MODELS,
} from "@/lib/openai-client";
import {
  getGlobalAiDailyRequestLimit,
  getSeoDraftBudgetLimit,
  isSeoDraftSpendConfigurationComplete,
  reserveGlobalAiRequest,
  reserveSeoDraftSpend,
  settleSeoDraftSpend,
} from "@/lib/ai-usage-budget";
import { prisma } from "@/lib/prisma";
import {
  hasDuplicateSeoArticleContent,
  normalizeSeoTitle,
  parseGeneratedSeoArticle,
} from "@/lib/seo/article-validation";
import {
  AFFILIATE_DISCLOSURE,
  APPROVED_AFFILIATE_PRODUCTS,
  getApprovedAffiliateProducts,
} from "@/lib/seo/affiliate-products";
import { APPROVED_SEO_TOPICS, type SeoTopic } from "@/lib/seo/topics";
import { isSeoWeeklySchedule, nextSeoPublicationSlot } from "@/lib/seo/publication-schedule";
import { selectSeoCatalogueProductIds } from "@/lib/seo/catalogue-selection";

const articleSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "title",
    "excerpt",
    "content",
    "seoTitle",
    "seoDescription",
    "tags",
    "sourceNotes",
    "affiliateProductIds",
  ],
  properties: {
    title: { type: "string" },
    excerpt: { type: "string" },
    content: { type: "string" },
    seoTitle: { type: "string" },
    seoDescription: { type: "string" },
    tags: { type: "array", items: { type: "string" } },
    sourceNotes: { type: "array", items: { type: "string" } },
    affiliateProductIds: { type: "array", items: { type: "string" } },
  },
} as const;

const editorialPrompt = `Write a genuinely useful, specific renovation guide for Ontario homeowners. This content will be reviewed by a human before publication.
Use Canadian English. Explain practical decisions and local context; avoid keyword repetition, generic filler, fabricated experience, fake quotes, fabricated search metrics, fake sources, unsupported code requirements, and unsupported exact prices or market ranges. Where no supplied evidence supports a price, explain the factors that affect cost and recommend itemized local quotes rather than inventing a number.
Write 800-1,200 words with a clear introduction, at least five useful H2/H3 headings, practical steps/checklists, a concise conclusion, and natural links only to the supplied QuoteXbert pages. No HTML. Avoid legal, structural, electrical, or safety advice beyond general cautions and refer readers to the relevant local authority or qualified professional.
Recommend only products whose IDs appear in the approved catalog. The catalog is empty unless supplied; never invent products, merchants, tracking IDs, product URLs, or prices. Return no more than three catalog IDs.
Do not claim that keyword metrics or Search Console research were used.`;
const SEO_MAX_OUTPUT_TOKENS = 5000;

export async function generateNextSeoDraft() {
  if (!isSeoDraftAutomationEnabled()) return { kind: "disabled" as const };

  const createdAtSlot = new Date();
  const slotKey = getSlotKey(createdAtSlot);
  const existingSlot = await prisma.seoArticle.findUnique({
    where: { slotKey },
    select: { id: true, status: true, slug: true },
  });
  if (existingSlot) {
    return { kind: "already-run" as const, status: existingSlot.status };
  }

  const topic = await selectNextTopic();
  if (!topic) return { kind: "empty" as const };

  const draftSlug = topic.id;
  const settings = await prisma.seoPublishingSettings.findUnique({
    where: { id: "default" },
    select: { weeklyLimit: true },
  });
  const weeklyLimit = settings?.weeklyLimit ?? 3;
  if (!isSeoWeeklySchedule(weeklyLimit)) throw new Error("Invalid SEO publication schedule");
  const baseUrl = (
    process.env.NEXT_PUBLIC_URL || "https://www.quotexbert.com"
  ).replace(/\/+$/, "");
  let reservation: { id: string };
  try {
    reservation = await prisma.seoArticle.create({
      data: {
        slotKey,
        topicId: topic.id,
        title: topic.titleBrief,
        slug: `generating-${slotKey}`,
        excerpt: "",
        content: "",
        category: topic.category,
        seoTitle: topic.titleBrief.slice(0, 70),
        seoDescription: `Draft in progress for ${topic.query}`.slice(0, 170),
        canonicalUrl: `${baseUrl}/blog/${draftSlug}`,
        status: "generating",
        scheduledFor: nextSeoPublicationSlot(createdAtSlot, weeklyLimit),
      },
      select: { id: true },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { kind: "already-run" as const, status: "generating" };
    }
    throw error;
  }

  try {
    const client = getSeoDraftingClient();
    if (!client)
      return recordFailure(reservation.id, slotKey, "SeoDraftingKeyUnavailable");
    const catalogueProductIds = await selectSeoCatalogueProductIds(topic);
    if (!(await reserveGlobalAiRequest("seo_drafting"))) {
      return recordFailure(reservation.id, slotKey, "GlobalAiUsageBudgetReached");
    }
    const spendReservation = await reserveSeoDraftSpend(SEO_MAX_OUTPUT_TOKENS);
    if (!spendReservation) {
      return recordFailure(reservation.id, slotKey, "SeoMonthlyBudgetUnavailable");
    }

    const response = await client.responses.create(
      {
        model: OPENAI_MODELS.seoDrafting,
        max_output_tokens: SEO_MAX_OUTPUT_TOKENS,
        store: false,
        input: [
          { role: "system", content: editorialPrompt },
          {
            role: "user",
            content: JSON.stringify({
              targetQuery: topic.query,
              titleBrief: topic.titleBrief,
              localContext: topic.city,
              category: topic.category,
              editorialFocus: topic.focus,
              allowedInternalLinks: topic.internalLinks,
              approvedAffiliateProducts: APPROVED_AFFILIATE_PRODUCTS,
              requiredDisclosure:
                APPROVED_AFFILIATE_PRODUCTS.length > 0
                  ? AFFILIATE_DISCLOSURE
                  : null,
              verifiedPriceData: null,
              verifiedExternalSources: [],
            }),
          },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "seo_article_draft",
            strict: true,
            schema: articleSchema,
          },
        },
      },
      { timeout: 45_000 },
    );
    await settleSeoDraftSpend(spendReservation, response.usage);

    let generated: ReturnType<typeof parseGeneratedSeoArticle> = null;
    try {
      generated = parseGeneratedSeoArticle(
        JSON.parse(response.output_text || ""),
        topic,
      );
    } catch {
      generated = null;
    }

    if (!generated) {
      return recordFailure(reservation.id, slotKey, "InvalidGeneratedArticle");
    }

    const normalizedTitle = normalizeSeoTitle(generated.title);
    if (
      await isDuplicateTopic(
        draftSlug,
        normalizedTitle,
        reservation.id,
        generated.content,
      )
    ) {
      return recordFailure(reservation.id, slotKey, "DuplicateArticle");
    }

    const article = await prisma.$transaction(async (tx) => {
      const saved = await tx.seoArticle.update({
        where: { id: reservation.id },
        data: {
          title: generated.title,
          slug: draftSlug,
          excerpt: generated.excerpt,
          content: appendAffiliateRecommendations(
            generated.content,
            generated.affiliateProductIds,
            topic,
          ),
          category: topic.category,
          tags: JSON.stringify(generated.tags),
          seoTitle: generated.seoTitle,
          seoDescription: generated.seoDescription,
          canonicalUrl: `${baseUrl}/blog/${draftSlug}`,
          affiliateProductIds: JSON.stringify(generated.affiliateProductIds),
          sourceNotes: "[]",
          status: "draft",
        },
        select: { id: true, slug: true, title: true, status: true },
      });
      if (catalogueProductIds.length) {
        await tx.affiliateProductArticle.createMany({
          data: catalogueProductIds.map((productId) => ({
            productId,
            articleId: saved.id,
          })),
          skipDuplicates: true,
        });
      }
      return saved;
    });

    return { kind: "created" as const, article };
  } catch (error) {
    const errorType =
      error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
        ? error.name
        : "GenerationError";
    return recordFailure(reservation.id, slotKey, errorType);
  }
}

export function isSeoDraftAutomationEnabled() {
  const safelyConfigured =
    process.env.SEO_DRAFT_AUTOMATION_ENABLED === "true" &&
    process.env.SEO_DRAFT_BUDGET_APPROVED === "true" &&
    process.env.SEO_PUBLISHING_SCHEMA_READY === "true" &&
    getSeoDraftingClient() !== null &&
    getGlobalAiDailyRequestLimit() !== null &&
    getSeoDraftBudgetLimit() !== null &&
    isSeoDraftSpendConfigurationComplete();
  if (!safelyConfigured) return false;

  if (process.env.VERCEL_ENV === "production") {
    return process.env.SEO_DRAFT_AUTOMATION_LIVE_APPROVED === "true";
  }
  return (
    process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" &&
    process.env.SEO_DRAFT_AUTOMATION_PREVIEW_ENABLED === "true"
  );
}

export function getNextPublicationSlot(now = new Date()) {
  return nextSeoPublicationSlot(now, 3);
}

async function selectNextTopic(): Promise<SeoTopic | null> {
  const existing = await prisma.seoArticle.findMany({
    where: { status: { not: "failed" } },
    select: { topicId: true, title: true, slug: true },
  });
  const usedTopicIds = new Set(existing.map((article) => article.topicId));
  const staticSlugs = new Set(Object.keys(blogPostMetadata));
  const staticTitles = new Set(
    Object.values(blogPostMetadata).map((article) =>
      normalizeSeoTitle(article.title),
    ),
  );
  const unused = APPROVED_SEO_TOPICS.filter(
    (topic) =>
      !usedTopicIds.has(topic.id) &&
      !staticSlugs.has(topic.id) &&
      !staticTitles.has(normalizeSeoTitle(topic.titleBrief)) &&
      !existing.some(
        (article) =>
          normalizeSeoTitle(article.title) === normalizeSeoTitle(topic.titleBrief),
      ),
  );
  return unused[0] ?? null;
}

async function isDuplicateTopic(
  slug: string,
  normalizedTitle: string,
  exceptId: string,
  content: string,
) {
  const existing = await prisma.seoArticle.findMany({
    where: { status: { not: "failed" }, id: { not: exceptId } },
    select: { slug: true, title: true, content: true },
  });
  return (
    existing.some(
      (article) =>
        article.slug === slug ||
        normalizeSeoTitle(article.title) === normalizedTitle,
    ) ||
    hasDuplicateSeoArticleContent(
      content,
      existing.map((article) => article.content),
    ) ||
    Object.keys(blogPostMetadata).includes(slug) ||
    Object.values(blogPostMetadata).some(
      (article) => normalizeSeoTitle(article.title) === normalizedTitle,
    )
  );
}

async function recordFailure(id: string, slotKey: string, errorType: string) {
  const article = await prisma.seoArticle.update({
    where: { id },
    data: {
      status: "failed",
      generationError: errorType,
      seoDescription:
        "Draft generation failed; inspect the failure type and retry in a later slot.",
      slug: `failed-${slotKey}`,
    },
    select: {
      id: true,
      slug: true,
      title: true,
      status: true,
      generationError: true,
    },
  });
  return { kind: "failed" as const, article };
}

function getSlotKey(date: Date) {
  return `seo-draft-${date.toISOString().slice(0, 10)}`;
}

function isUniqueConstraintError(error: unknown) {
  return (
    !!error &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

function appendAffiliateRecommendations(
  content: string,
  productIds: string[],
  topic: SeoTopic,
) {
  const products = getApprovedAffiliateProducts(productIds).filter(
    (product) =>
      product.category.toLowerCase() === topic.category.toLowerCase() ||
      product.category.toLowerCase() === "general",
  );
  const safeProducts = products.filter((product) => {
    try {
      const url = new URL(product.url);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  });
  if (!safeProducts.length) return content;

  return `${content.trim()}\n\n## Relevant tools and materials\n\n${AFFILIATE_DISCLOSURE}\n\n${safeProducts
    .map((product) => `- [${product.name}](${product.url})`)
    .join("\n")}`;
}
