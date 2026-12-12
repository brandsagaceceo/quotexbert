import { blogPostMetadata } from "@/app/blog/blog-metadata";
import { prisma } from "@/lib/prisma";
import {
  hasDuplicateSeoArticleContent,
  normalizeSeoTitle,
  parseSeoArticleEdits,
} from "@/lib/seo/article-validation";
import {
  isSeoPublicationDay,
  isSeoWeeklySchedule,
  utcWeekStart,
} from "@/lib/seo/publication-schedule";
import { APPROVED_SEO_TOPICS } from "@/lib/seo/topics";

export function isSeoScheduledPublishingEnabled(): boolean {
  if (process.env.SEO_SCHEDULED_PUBLISHING_ENABLED !== "true") return false;
  if (process.env.SEO_PUBLISHING_SCHEMA_READY !== "true") return false;
  return process.env.VERCEL_ENV === "production"
    ? process.env.SEO_SCHEDULED_PUBLISHING_LIVE_APPROVED === "true"
    : process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" &&
        process.env.SEO_SCHEDULED_PUBLISHING_PREVIEW_ENABLED === "true";
}

export async function publishDueSeoArticle(now = new Date()) {
  return prisma.$transaction(
    async (tx) => {
      // The settings row serializes competing scheduler runs and admin changes.
      await tx.$queryRaw`SELECT "id" FROM "seo_publishing_settings" WHERE "id" = ${"default"} FOR UPDATE`;
      const settings = await tx.seoPublishingSettings.findUnique({
        where: { id: "default" },
        select: { autoPublish: true, paused: true, weeklyLimit: true },
      });
      if (!settings || !settings.autoPublish || settings.paused)
        return { publishedCount: 0, reason: "disabled" };
      if (!isSeoWeeklySchedule(settings.weeklyLimit))
        throw new Error("Invalid SEO publication schedule");
      if (!isSeoPublicationDay(now, settings.weeklyLimit))
        return { publishedCount: 0, reason: "outside_slot" };

      const dayStart = new Date(now);
      dayStart.setUTCHours(0, 0, 0, 0);
      const [dayCount, weekCount] = await Promise.all([
        tx.seoArticle.count({
          where: {
            status: "published",
            publishedAt: { gte: dayStart, lte: now },
          },
        }),
        tx.seoArticle.count({
          where: {
            status: "published",
            publishedAt: { gte: utcWeekStart(now), lte: now },
          },
        }),
      ]);
      if (dayCount || weekCount >= settings.weeklyLimit)
        return { publishedCount: 0, reason: "limit" };

      const authorized = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT a."id" FROM "seo_articles" a
      WHERE a."status" = 'approved'
        AND a."approvedAt" IS NOT NULL
        AND a."scheduledFor" <= (${now}::timestamptz AT TIME ZONE 'UTC')
        AND EXISTS (
          SELECT 1 FROM "seo_publishing_events" e
          WHERE e."articleId" = a."id" AND e."action" = 'auto_schedule'
            AND e."actorId" IS NOT NULL
            AND e."detail"::jsonb = jsonb_build_object(
              'approvedAt', to_char(a."approvedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
              'scheduledFor', to_char(a."scheduledFor", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            )
        )
      ORDER BY a."scheduledFor" ASC, a."id" ASC
      LIMIT 100
    `;
      const candidates = await tx.seoArticle.findMany({
        where: {
          id: { in: authorized.map((item) => item.id) },
          status: "approved",
          approvedAt: { not: null },
          scheduledFor: { lte: now },
        },
        orderBy: [{ scheduledFor: "asc" }, { id: "asc" }],
        take: 100,
      });
      const published = await tx.seoArticle.findMany({
        where: { status: "published" },
        select: { slug: true, title: true, topicId: true, content: true },
      });
      let blockedCount = 0;
      for (const article of candidates) {
        if (!article.approvedAt || !article.scheduledFor) continue;
        const approval = await tx.seoPublishingEvent.findFirst({
          where: {
            articleId: article.id,
            action: "auto_schedule",
            detail: JSON.stringify({
              approvedAt: article.approvedAt.toISOString(),
              scheduledFor: article.scheduledFor.toISOString(),
            }),
            actorId: { not: null },
          },
          select: { actorId: true },
        });
        if (!approval) continue;
        const topic = APPROVED_SEO_TOPICS.find(
          (item) => item.id === article.topicId,
        );
        let tags: unknown;
        let affiliateProductIds: unknown;
        try {
          tags = JSON.parse(article.tags);
          affiliateProductIds = JSON.parse(article.affiliateProductIds);
        } catch {
          blockedCount++;
          continue;
        }
        const normalizedTitle = normalizeSeoTitle(article.title);
        const duplicate =
          Object.entries(blogPostMetadata).some(
            ([slug, metadata]) =>
              slug === article.slug ||
              normalizeSeoTitle(metadata.title) === normalizedTitle,
          ) ||
          published.some(
            (other) =>
              other.slug === article.slug ||
              other.topicId === article.topicId ||
              normalizeSeoTitle(other.title) === normalizedTitle,
          ) ||
          hasDuplicateSeoArticleContent(
            article.content,
            published.map((other) => other.content),
          );
        if (
          !topic ||
          duplicate ||
          !parseSeoArticleEdits(
            { ...article, tags, affiliateProductIds },
            topic,
          )
        ) {
          blockedCount++;
          continue;
        }
        const updated = await tx.seoArticle.updateMany({
          where: {
            id: article.id,
            status: "approved",
            approvedAt: article.approvedAt,
            scheduledFor: article.scheduledFor,
            updatedAt: article.updatedAt,
          },
          data: { status: "published", publishedAt: now },
        });
        if (updated.count !== 1) continue;
        await tx.seoPublishingSettings.update({
          where: { id: "default" },
          data: { lastPublishedAt: now },
          select: { id: true },
        });
        await tx.seoPublishingEvent.create({
          data: {
            articleId: article.id,
            actorId: approval.actorId,
            action: "auto_published",
            detail:
              "Previously approved article published at its authorized time.",
          },
        });
        return { publishedCount: 1, blockedCount };
      }
      return { publishedCount: 0, blockedCount };
    },
    { isolationLevel: "Serializable" },
  );
}
