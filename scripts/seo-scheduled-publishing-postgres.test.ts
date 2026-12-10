import assert from "node:assert/strict";
import { prisma } from "../lib/prisma";
import { publishDueSeoArticle } from "../lib/seo/scheduled-publishing";

async function main() {
  const marker = process.env.QX_SEO_TEST_MARKER;
  const databaseUrl = process.env.DATABASE_URL;
  assert.ok(marker && /^[0-9a-f]{32}$/.test(marker));
  assert.ok(databaseUrl);
  const url = new URL(databaseUrl);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55439");
  assert.equal(url.pathname, `/qx_seo_${marker}`);
  const identities = await prisma.$queryRaw<
    Array<{ identity: string }>
  >`SELECT identity FROM qx_seo_guard.identity`;
  assert.equal(identities.length, 1);
  assert.equal(identities[0]?.identity, marker);

  const now = new Date("2026-04-06T15:00:00Z");
  const approvedAt = new Date("2026-04-01T10:00:00Z");
  const scheduledFor = new Date("2026-04-06T14:00:00Z");
  await prisma.seoPublishingSettings.create({
    data: { id: "default", autoPublish: true, weeklyLimit: 3 },
    select: { id: true },
  });
  const makeArticle = (id: string, topicId: string) => ({
    id,
    topicId,
    slug: `test-${id}`,
    title: `A practical guide to ${id} renovation planning in Ontario`,
    excerpt:
      "Consider scope, materials, contractor quotes, timing and practical options before you begin.",
    content: `## Planning\n${"renovation ".repeat(150)}\n## Materials\n${"cabinets ".repeat(150)}\n## Quotes\n${"questions ".repeat(150)}`,
    category: "Kitchen",
    seoTitle: "Practical renovation planning for Ontario homeowners",
    seoDescription:
      "A practical guide to planning renovation projects, comparing materials and reviewing contractor quotes in Ontario.",
    canonicalUrl: `https://example.invalid/blog/test-${id}`,
    status: "approved",
    approvedAt,
    scheduledFor,
  });
  await prisma.seoArticle.create({
    data: makeArticle("unconsented", "bowmanville-deck-repair"),
  });
  await prisma.seoArticle.createMany({
    data: Array.from({ length: 101 }, (_, index) =>
      makeArticle(`backlog-${index}`, "bowmanville-deck-repair"),
    ),
  });
  await prisma.seoArticle.create({
    data: makeArticle("authorized", "whitby-kitchen-cabinet-replacement"),
  });
  await prisma.seoPublishingEvent.create({
    data: {
      articleId: "authorized",
      actorId: "fixture-admin",
      action: "auto_schedule",
      detail: JSON.stringify({
        approvedAt: approvedAt.toISOString(),
        scheduledFor: scheduledFor.toISOString(),
      }),
    },
  });
  const check = await prisma.$queryRaw<
    Array<{ approved: string; scheduled: string; event: string }>
  >`
    SELECT to_char(a."approvedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS approved,
           to_char(a."scheduledFor", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS scheduled,
           e."detail" AS event
    FROM "seo_articles" a JOIN "seo_publishing_events" e ON e."articleId" = a."id"
    WHERE a."id" = 'authorized'
  `;
  assert.equal(check[0]?.approved, approvedAt.toISOString());
  assert.equal(check[0]?.scheduled, scheduledFor.toISOString());
  const found = await prisma.seoPublishingEvent.findFirst({
    where: {
      articleId: "authorized",
      action: "auto_schedule",
      detail: JSON.stringify({
        approvedAt: approvedAt.toISOString(),
        scheduledFor: scheduledFor.toISOString(),
      }),
      actorId: { not: null },
    },
  });
  assert.ok(found);
  const conditions = await prisma.$queryRaw<
    Array<{ due: boolean; matched: boolean }>
  >`
    SELECT a."scheduledFor" <= (${now}::timestamptz AT TIME ZONE 'UTC') AS due,
      e."detail"::jsonb = jsonb_build_object(
        'approvedAt', to_char(a."approvedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'scheduledFor', to_char(a."scheduledFor", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      ) AS matched
    FROM "seo_articles" a JOIN "seo_publishing_events" e ON e."articleId" = a."id"
    WHERE a."id" = 'authorized'
  `;
  assert.deepEqual(conditions[0], { due: true, matched: true });
  const authorizedIds = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT a."id" FROM "seo_articles" a
    WHERE a."status" = 'approved' AND a."approvedAt" IS NOT NULL AND a."scheduledFor" <= (${now}::timestamptz AT TIME ZONE 'UTC')
      AND EXISTS (
        SELECT 1 FROM "seo_publishing_events" e WHERE e."articleId" = a."id"
          AND e."action" = 'auto_schedule' AND e."actorId" IS NOT NULL
          AND e."detail"::jsonb = jsonb_build_object(
            'approvedAt', to_char(a."approvedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'scheduledFor', to_char(a."scheduledFor", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          )
      )
  `;
  assert.deepEqual(
    authorizedIds.map((row) => row.id),
    ["authorized"],
  );

  await prisma.$executeRaw`ALTER TABLE "seo_publishing_events" ADD CONSTRAINT qx_test_reject_publish CHECK ("action" <> 'auto_published')`;
  await assert.rejects(() => publishDueSeoArticle(now));
  assert.equal(
    (await prisma.seoArticle.findUniqueOrThrow({ where: { id: "authorized" } }))
      .status,
    "approved",
  );
  assert.equal(
    (
      await prisma.seoPublishingSettings.findUniqueOrThrow({
        where: { id: "default" },
        select: { lastPublishedAt: true },
      })
    ).lastPublishedAt,
    null,
  );
  await prisma.$executeRaw`ALTER TABLE "seo_publishing_events" DROP CONSTRAINT qx_test_reject_publish`;

  const outcomes = await Promise.allSettled([
    publishDueSeoArticle(now),
    publishDueSeoArticle(now),
  ]);
  assert.equal(
    outcomes.filter(
      (result) =>
        result.status === "fulfilled" && result.value.publishedCount === 1,
    ).length,
    1,
  );
  for (const result of outcomes) {
    if (result.status === "rejected") {
      assert.equal((result.reason as { code?: string }).code, "P2034");
    }
  }
  assert.equal(
    await prisma.seoArticle.count({ where: { status: "published" } }),
    1,
  );
  assert.equal(
    (
      await prisma.seoArticle.findUniqueOrThrow({
        where: { id: "unconsented" },
      })
    ).status,
    "approved",
  );
  assert.equal(
    await prisma.seoPublishingEvent.count({
      where: { action: "auto_published" },
    }),
    1,
  );
  assert.equal((await publishDueSeoArticle(now)).publishedCount, 0);
  console.log(
    "Isolated PostgreSQL SEO scheduling, rollback and concurrency tests passed",
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
