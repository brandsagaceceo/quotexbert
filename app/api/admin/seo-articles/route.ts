import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSeoDraftBudget } from "@/lib/ai-usage-budget";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { isInspirationFeedEnabled } from "@/lib/inspiration/feature-flags";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const admin = await resolveSeoAdmin();
    if (!admin)
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const articles = await prisma.seoArticle.findMany({
      orderBy: [{ createdAt: "desc" }],
      take: 100,
      select: {
        id: true,
        slotKey: true,
        topicId: true,
        title: true,
        slug: true,
        excerpt: true,
        content: true,
        category: true,
        tags: true,
        seoTitle: true,
        seoDescription: true,
        affiliateProductIds: true,
        status: true,
        scheduledFor: true,
        approvedAt: true,
        publishedAt: true,
        generationError: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    let budget: Awaited<ReturnType<typeof getSeoDraftBudget>> = null;
    let budgetError: string | null = null;
    try {
      budget = await getSeoDraftBudget();
    } catch (error) {
      console.error(
        "[SEO_ADMIN] Failed to load draft budget",
        safeErrorType(error),
      );
      budgetError =
        "Budget information is unavailable; drafting must remain disabled.";
    }

    let authorizedSchedules: Set<string> | null = new Set();
    const scheduledArticles = articles.filter(
      (article) =>
        article.status === "approved" &&
        article.approvedAt &&
        article.scheduledFor,
    );
    if (scheduledArticles.length) {
      try {
        const events = await prisma.seoPublishingEvent.findMany({
          where: {
            articleId: { in: scheduledArticles.map((article) => article.id) },
            action: "auto_schedule",
            actorId: { not: null },
          },
          select: { articleId: true, detail: true },
        });
        authorizedSchedules = new Set(
          events.map((event) => `${event.articleId}:${event.detail}`),
        );
      } catch (error) {
        console.error(
          "[SEO_ADMIN] Failed to load publication authorizations",
          safeErrorType(error),
        );
        authorizedSchedules = null;
      }
    }

    let catalogueSelections: Array<{
      articleId: string;
      product: { id: string; name: string; active: boolean; editorialStatus: string; verificationStatus: string };
    }> | null = null;
    let catalogueError: string | null = null;
    if (isInspirationFeedEnabled()) {
      try {
        catalogueSelections = await prisma.affiliateProductArticle.findMany({
          where: { articleId: { in: articles.map((article) => article.id) } },
          select: {
            articleId: true,
            product: { select: { id: true, name: true, active: true, editorialStatus: true, verificationStatus: true } },
          },
        });
      } catch (error) {
        console.error("[SEO_ADMIN] Failed to load catalogue selections", safeErrorType(error));
        catalogueError = "Catalogue selections are unavailable; verify them before approving articles.";
      }
    }

    return NextResponse.json({
      articles: articles.map((article) => ({
        ...article,
        catalogueProducts: catalogueSelections?.filter((item) => item.articleId === article.id).map((item) => item.product) ?? null,
        tags: parseStringArray(article.tags),
        affiliateProductIds: parseStringArray(article.affiliateProductIds),
        autoScheduleAuthorized: !authorizedSchedules
          ? null
          : Boolean(
              article.status === "approved" &&
                article.approvedAt &&
                article.scheduledFor &&
                authorizedSchedules.has(
                  `${article.id}:${JSON.stringify({
                    approvedAt: article.approvedAt.toISOString(),
                    scheduledFor: article.scheduledFor.toISOString(),
                  })}`,
                ),
            ),
      })),
      budget,
      budgetError,
      catalogueError,
    });
  } catch (error) {
    console.error("[SEO_ADMIN] Failed to list articles", safeErrorType(error));
    return NextResponse.json(
      { error: "Unable to load SEO articles" },
      { status: 500 },
    );
  }
}

function parseStringArray(value: string) {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) &&
      parsed.every((item) => typeof item === "string")
      ? parsed
      : [];
  } catch {
    return [];
  }
}

function safeErrorType(error: unknown) {
  return error instanceof Error &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
}
