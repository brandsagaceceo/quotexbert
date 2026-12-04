import {
  AI_USAGE_COST_EVENT,
  getAiCostRates,
  recordGlobalAiUsage,
  reserveGlobalAiRequest,
} from "@/lib/ai-usage-budget";
import { prisma } from "@/lib/prisma";
import { getOpenAIClient, OPENAI_MODELS } from "@/lib/openai-client";
import { getBlogPostMeta } from "@/app/blog/blog-metadata";
import { isInspirationFeedEnabled } from "@/lib/inspiration/feature-flags";
import { isSafeInspirationText } from "@/lib/inspiration/safety";

const BUNDLE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "caption",
    "articleUpdateDraft",
    "imageAlt",
    "imagePrompt",
    "shareTitle",
    "shareDescription",
  ],
  properties: {
    caption: { type: "string" },
    articleUpdateDraft: { type: "string" },
    imageAlt: { type: "string" },
    imagePrompt: { type: "string" },
    shareTitle: { type: "string" },
    shareDescription: { type: "string" },
  },
} as const;

const DAILY_OUTPUT_TOKEN_LIMIT = 1800;
const MAX_PROMPT_TOKENS = 2200;
const RECENT_FEATURE_WINDOW_DAYS = 30;

export async function generateDailyInspirationBundle() {
  if (!isDailyBundleEnabled()) return { kind: "disabled" as const };
  const now = new Date();
  const dayKey = now.toISOString().slice(0, 10);
  const idempotencyKey = `inspiration-daily:${dayKey}`;
  const existing = await prisma.inspirationContentBundle.findUnique({
    where: { idempotencyKey },
    select: { id: true, status: true, failureType: true },
  });
  if (existing) {
    return {
      kind: "already-run" as const,
      status: existing.status,
      failureType: existing.failureType,
    };
  }

  const product = await chooseProduct(now);
  if (!product)
    return {
      kind: "empty" as const,
      reason:
        "No recently verified, approved product with a published related guide is available.",
    };

  const article = await prisma.seoArticle.findFirst({
    where: {
      slug: product.relatedBlogSlug!,
      status: "published",
      publishedAt: { not: null },
    },
    select: { id: true, slug: true, title: true },
  });
  const relatedBlogExists =
    Boolean(getBlogPostMeta(product.relatedBlogSlug!)) || Boolean(article);
  if (!relatedBlogExists)
    return {
      kind: "empty" as const,
      reason: "The product's related guide is no longer published.",
    };

  const reservation = await prisma.inspirationContentBundle
    .create({
      data: {
        idempotencyKey,
        productId: product.id,
        articleId: article?.id || null,
        relatedBlogSlug: product.relatedBlogSlug,
        discoverySource: "approved_catalog_fallback",
        status: "generating",
      },
      select: { id: true },
    })
    .catch((error: unknown) => {
      if (isUniqueConstraintError(error)) return null;
      throw error;
    });
  if (!reservation) {
    const duplicate = await prisma.inspirationContentBundle.findUnique({
      where: { idempotencyKey },
      select: { id: true, status: true, failureType: true },
    });
    return {
      kind: "already-run" as const,
      status: duplicate?.status || "generating",
      failureType: duplicate?.failureType || null,
    };
  }

  const rates = getAiCostRates("inspiration_bundle");
  const budgetUsd = parsePositiveAmount(
    process.env.INSPIRATION_AI_DAILY_BUDGET_USD,
  );
  const maximumCostUsd = rates ? estimateMaximumCost(rates) : null;
  if (
    !rates ||
    rates.inputPerMillionUsd <= 0 ||
    rates.outputPerMillionUsd <= 0 ||
    budgetUsd === null ||
    maximumCostUsd === null ||
    maximumCostUsd > budgetUsd
  ) {
    await failBundle(reservation.id, "AiSpendBudgetNotConfigured");
    return {
      kind: "blocked" as const,
      reason: "An explicit AI daily budget and model cost rates are required.",
    };
  }
  const currentSpend = await getCurrentDailySpend(now);
  if (currentSpend + maximumCostUsd > budgetUsd) {
    await failBundle(reservation.id, "AiDailyBudgetReached");
    return {
      kind: "blocked" as const,
      reason: "The configured inspiration AI daily budget would be exceeded.",
    };
  }
  if (!(await reserveGlobalAiRequest("inspiration_bundle"))) {
    await failBundle(reservation.id, "GlobalAiRequestLimitReached");
    return {
      kind: "blocked" as const,
      reason: "The global AI request limit is missing or has been reached.",
    };
  }

  const client = getOpenAIClient();
  if (!client) {
    await failBundle(reservation.id, "OpenAiUnavailable");
    return {
      kind: "failed" as const,
      reason: "The configured AI provider is unavailable.",
    };
  }

  try {
    const response = await client.responses.create(
      {
        model: OPENAI_MODELS.seoDrafting,
        max_output_tokens: DAILY_OUTPUT_TOKEN_LIMIT,
        store: false,
        input: [
          {
            role: "system",
            content: [
              "Prepare an original, concise QuoteXbert inspiration bundle for human review.",
              "Use only the supplied approved product description and published article title; do not invent product features, dimensions, prices, discounts, ratings, availability, warranties, or installation requirements.",
              "Do not include links, URLs, contact details, exact addresses, or off-platform contact requests.",
              "The image prompt must describe a general room-design concept inspired by the article; do not depict an exact purchasable product, brand, logo, label, or packaging. The final image must be clearly labeled as an AI concept.",
              "Prepare an editorial update draft for the existing guide, not a new article. Cover practical pros and cons, design fit, materials and installation considerations, what to verify before buying, renovation-cost considerations, and alternatives. Use headings and at least 400 useful words. Never invent product specifications or prices; clearly mark details that an editor must verify.",
              "Write Canadian English, be useful rather than salesy, and avoid claims not supported by the supplied context.",
            ].join(" "),
          },
          {
            role: "user",
            content: JSON.stringify({
              product: {
                name: product.name,
                category: product.category,
                approvedDescription: product.description,
              },
              publishedGuide: {
                slug: product.relatedBlogSlug,
                title: article?.title || product.articleTitle,
              },
              requiredAmazonDisclosure:
                "As an Amazon Associate I earn from qualifying purchases.",
            }),
          },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "inspiration_bundle",
            strict: true,
            schema: BUNDLE_SCHEMA,
          },
        },
      },
      { timeout: 45_000 },
    );
    if (
      !(await recordGlobalAiUsage(
        "inspiration_bundle",
        OPENAI_MODELS.seoDrafting,
        response,
      ))
    ) {
      await failBundle(reservation.id, "AiUsageRecordFailed");
      return {
        kind: "failed" as const,
        reason:
          "AI usage could not be recorded; this bundle was not added to the review queue.",
      };
    }

    let output: unknown;
    try {
      output = JSON.parse(response.output_text || "");
    } catch {
      output = null;
    }
    const content = parseBundleOutput(output);
    if (!content) {
      await failBundle(reservation.id, "InvalidGeneratedContent");
      return {
        kind: "failed" as const,
        reason: "The generated bundle did not pass content validation.",
      };
    }

    const bundle = await prisma.inspirationContentBundle.update({
      where: { id: reservation.id },
      data: {
        caption: content.caption,
        articleUpdateDraft: content.articleUpdateDraft,
        imageAlt: content.imageAlt,
        imagePrompt: content.imagePrompt,
        shareTitle: content.shareTitle,
        shareDescription: content.shareDescription,
        imageRightsSource: "ai_concept_image_required",
        status: "pending_review",
      },
      select: {
        id: true,
        status: true,
        relatedBlogSlug: true,
        product: { select: { name: true } },
      },
    });
    return { kind: "created" as const, bundle };
  } catch (error) {
    await failBundle(reservation.id, safeErrorType(error));
    throw error;
  }
}

export function isDailyBundleEnabled(): boolean {
  if (!isInspirationFeedEnabled()) return false;
  if (process.env.INSPIRATION_DAILY_BUNDLE_ENABLED !== "true") return false;
  if (process.env.VERCEL_ENV === "production") {
    return process.env.INSPIRATION_DAILY_BUNDLE_LIVE_APPROVED === "true";
  }
  return (
    process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" &&
    process.env.INSPIRATION_PREVIEW_WRITES_ENABLED === "true"
  );
}

async function chooseProduct(now: Date) {
  const verifiedSince = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const recentSince = new Date(
    now.getTime() - RECENT_FEATURE_WINDOW_DAYS * 24 * 60 * 60 * 1000,
  );
  const [products, recentPosts, recentBundles] = await Promise.all([
    prisma.affiliateProduct.findMany({
      where: {
        active: true,
        editorialStatus: "approved",
        verificationStatus: "verified",
        lastVerifiedAt: { gte: verifiedSince },
        relatedBlogSlug: { not: null },
      },
      orderBy: [{ lastVerifiedAt: "asc" }, { id: "asc" }],
      take: 100,
      select: {
        id: true,
        name: true,
        category: true,
        description: true,
        relatedBlogSlug: true,
        articles: { select: { article: { select: { title: true } } }, take: 1 },
      },
    }),
    prisma.inspirationPostProduct.findMany({
      where: { createdAt: { gte: recentSince } },
      select: { productId: true },
    }),
    prisma.inspirationContentBundle.findMany({
      where: { createdAt: { gte: recentSince }, productId: { not: null } },
      select: { productId: true },
    }),
  ]);
  const used = new Set([
    ...recentPosts.map((entry) => entry.productId),
    ...recentBundles
      .map((entry) => entry.productId)
      .filter((value): value is string => Boolean(value)),
  ]);
  const candidate = products.find(
    (item) => item.relatedBlogSlug && !used.has(item.id),
  );
  if (!candidate) return null;
  return {
    ...candidate,
    articleTitle:
      candidate.articles[0]?.article.title ||
      getBlogPostMeta(candidate.relatedBlogSlug!)?.title ||
      candidate.relatedBlogSlug!,
  };
}

async function getCurrentDailySpend(now: Date): Promise<number> {
  const dayStart = new Date(now);
  dayStart.setUTCHours(0, 0, 0, 0);
  let cursor: string | undefined;
  let total = 0;
  for (;;) {
    const events = await prisma.analytics.findMany({
      where: { eventName: AI_USAGE_COST_EVENT, timestamp: { gte: dayStart } },
      orderBy: { id: "asc" },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, eventData: true },
      take: 500,
    });
    for (const event of events) {
      const data = event.eventData;
      if (!data || typeof data !== "object" || Array.isArray(data)) continue;
      const record = data as Record<string, unknown>;
      if (
        record.feature === "inspiration_bundle" &&
        typeof record.estimatedCostUsd === "number"
      ) {
        total += Math.max(0, record.estimatedCostUsd);
      }
    }
    if (events.length < 500) return total;
    const lastEvent = events.at(-1);
    if (!lastEvent) return total;
    cursor = lastEvent.id;
  }
}

function estimateMaximumCost(
  rates: NonNullable<ReturnType<typeof getAiCostRates>>,
): number {
  return (
    (MAX_PROMPT_TOKENS / 1_000_000) * rates.inputPerMillionUsd +
    (DAILY_OUTPUT_TOKEN_LIMIT / 1_000_000) * rates.outputPerMillionUsd
  );
}

function parseBundleOutput(value: unknown): {
  caption: string;
  articleUpdateDraft: string;
  imageAlt: string;
  imagePrompt: string;
  shareTitle: string;
  shareDescription: string;
} | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  const fields = [
    "caption",
    "articleUpdateDraft",
    "imageAlt",
    "imagePrompt",
    "shareTitle",
    "shareDescription",
  ] as const;
  if (fields.some((field) => typeof item[field] !== "string")) return null;
  const output = {
    caption: (item.caption as string).trim(),
    articleUpdateDraft: (item.articleUpdateDraft as string).trim(),
    imageAlt: (item.imageAlt as string).trim(),
    imagePrompt: (item.imagePrompt as string).trim(),
    shareTitle: (item.shareTitle as string).trim(),
    shareDescription: (item.shareDescription as string).trim(),
  };
  if (
    output.caption.length < 60 ||
    output.caption.length > 700 ||
    output.articleUpdateDraft.length < 1500 ||
    output.articleUpdateDraft.length > 7000 ||
    output.imageAlt.length < 20 ||
    output.imageAlt.length > 220 ||
    output.imagePrompt.length < 80 ||
    output.imagePrompt.length > 900 ||
    output.shareTitle.length < 15 ||
    output.shareTitle.length > 120 ||
    output.shareDescription.length < 40 ||
    output.shareDescription.length > 200 ||
    fields.some((field) => !isSafeInspirationText(output[field]))
  )
    return null;
  return output;
}

async function failBundle(id: string, reason: string): Promise<void> {
  await prisma.inspirationContentBundle.update({
    where: { id },
    data: { status: "failed", failureType: reason.slice(0, 80) },
  });
}

function parsePositiveAmount(value: string | undefined): number | null {
  if (!value?.trim()) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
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
