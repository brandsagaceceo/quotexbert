import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { isCatalogueGuideRewritten } from "@/lib/seo/catalogue-guide";
import { CATALOGUE_GUIDE_SLOT_PREFIX } from "@/lib/seo/affiliate-products";
import { hasDuplicateSeoArticleContent } from "@/lib/seo/article-validation";
import { APPROVED_SEO_TOPICS } from "@/lib/seo/topics";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const admin = await resolveSeoAdmin();
    if (!admin)
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const rawBody = await request.text();
    if (rawBody.length > 2_000) {
      return NextResponse.json(
        { error: "Request is too large" },
        { status: 413 },
      );
    }
    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }
    const action =
      body && typeof body === "object" && "action" in body
        ? (body as { action?: unknown }).action
        : null;
    if (!["approve", "reject", "publish"].includes(String(action))) {
      return NextResponse.json(
        { error: "Unsupported action" },
        { status: 400 },
      );
    }

    const article = await prisma.seoArticle.findUnique({
      where: { id: params.id },
      select: { id: true, status: true, updatedAt: true, slotKey: true, topicId: true, content: true },
    });
    if (!article)
      return NextResponse.json({ error: "Article not found" }, { status: 404 });

    if (action === "approve" || action === "publish") {
      const otherArticles = await prisma.seoArticle.findMany({
        where: { id: { not: article.id }, status: { not: "failed" } },
        select: { content: true },
      });
      if (
        hasDuplicateSeoArticleContent(
          article.content,
          otherArticles.map((other) => other.content),
        )
      ) {
        return NextResponse.json(
          {
            error:
              "This article duplicates existing content. Edit it before approval.",
          },
          { status: 409 },
        );
      }
    }

    let data: { status: string; approvedAt?: Date; publishedAt?: Date };
    if (action === "approve") {
      if (article.status !== "draft") {
        return NextResponse.json(
          { error: "Only drafts can be approved" },
          { status: 409 },
        );
      }
      if (article.slotKey?.startsWith(CATALOGUE_GUIDE_SLOT_PREFIX)) {
        const topic = APPROVED_SEO_TOPICS.find((item) => item.id === article.topicId);
        if (!topic || !isCatalogueGuideRewritten(article.content, topic)) {
          return NextResponse.json(
            { error: "Substantially rewrite the catalogue starter using verified, topic-specific information before approval." },
            { status: 400 },
          );
        }
      }
      data = { status: "approved", approvedAt: new Date() };
    } else if (action === "reject") {
      if (article.status === "published") {
        return NextResponse.json(
          { error: "Published articles cannot be rejected" },
          { status: 409 },
        );
      }
      data = { status: "rejected" };
    } else {
      if (article.status !== "approved") {
        return NextResponse.json(
          { error: "Only approved articles can be published" },
          { status: 409 },
        );
      }
      if (process.env.VERCEL_ENV !== "production") {
        return NextResponse.json(
          {
            error:
              "Public publishing is disabled outside the Production environment",
          },
          { status: 403 },
        );
      }
      data = { status: "published", publishedAt: new Date() };
    }

    const updated = await prisma.seoArticle.updateMany({
      where: {
        id: article.id,
        status: article.status,
        updatedAt: article.updatedAt,
      },
      data,
    });
    if (updated.count !== 1) {
      return NextResponse.json(
        { error: "Article changed. Refresh and try again." },
        { status: 409 },
      );
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error(
      "[SEO_ADMIN] Failed to apply article action",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Unable to update article status" },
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
