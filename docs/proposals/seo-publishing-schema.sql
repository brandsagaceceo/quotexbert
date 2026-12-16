-- PROPOSAL ONLY: confirm the production branch, inspect migration history,
-- verify the Neon recovery point, and obtain explicit approval before applying.
-- This is additive to the existing seo_articles and analytics tables.
BEGIN;

CREATE TABLE "public"."seo_publishing_settings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "autoPublish" BOOLEAN NOT NULL DEFAULT false,
  "paused" BOOLEAN NOT NULL DEFAULT false,
  "weeklyLimit" INTEGER NOT NULL DEFAULT 3,
  "amazonCanadaTag" TEXT,
  "inspirationDraftDays" INTEGER,
  "lastPublishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "seo_publishing_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."seo_publishing_events" (
  "id" TEXT NOT NULL,
  "articleId" TEXT,
  "actorId" TEXT,
  "action" TEXT NOT NULL,
  "detail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "seo_publishing_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "seo_publishing_events_createdAt_idx"
  ON "public"."seo_publishing_events"("createdAt");
CREATE INDEX "seo_publishing_events_articleId_createdAt_idx"
  ON "public"."seo_publishing_events"("articleId", "createdAt");

CREATE TABLE "public"."seo_content_update_proposals" (
  "id" TEXT NOT NULL,
  "articleId" TEXT NOT NULL,
  "baseUpdatedAt" TIMESTAMP(3) NOT NULL,
  "proposedData" JSONB NOT NULL,
  "reason" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "proposedBy" TEXT NOT NULL,
  "reviewedBy" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "seo_content_update_proposals_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "seo_content_update_proposals_articleId_status_createdAt_idx"
  ON "public"."seo_content_update_proposals"("articleId", "status", "createdAt");
CREATE INDEX "seo_content_update_proposals_status_createdAt_idx"
  ON "public"."seo_content_update_proposals"("status", "createdAt");

INSERT INTO "public"."seo_publishing_settings" (
  "id",
  "autoPublish",
  "paused",
  "weeklyLimit",
  "createdAt",
  "updatedAt"
) VALUES (
  'default',
  false,
  false,
  3,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);

COMMIT;
