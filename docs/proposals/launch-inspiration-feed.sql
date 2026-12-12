-- REVIEW PROPOSAL ONLY: no production execution without separate approval,
-- verified recovery, target-schema comparison, and isolated rehearsal.
-- Exact historical Feed DDL from commit 2325576368410f017643939ff0269670a86b911f.
-- Requires existing users, portfolio_items and seo_articles parent keys.
-- Apply atomically and reconcile migration history; do not merge the source PR.

CREATE TABLE "inspiration_posts" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "portfolioItemId" TEXT,
    "title" TEXT NOT NULL,
    "caption" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "contentType" TEXT NOT NULL DEFAULT 'homeowner',
    "imagePath" TEXT,
    "imageUrl" TEXT,
    "imageAlt" TEXT NOT NULL,
    "imageRightsSource" TEXT NOT NULL,
    "aiGenerated" BOOLEAN NOT NULL DEFAULT false,
    "beforeAfter" BOOLEAN NOT NULL DEFAULT false,
    "ownershipConfirmedAt" TIMESTAMP(3),
    "publicationPermissionAt" TIMESTAMP(3),
    "clientPermissionAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'pending',
    "moderatedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "moderatorId" TEXT,
    "moderationNote" TEXT,
    "relatedBlogSlug" TEXT,
    "scheduledFor" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "inspiration_posts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inspiration_comments" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'published',
    "moderatedAt" TIMESTAMP(3),
    "moderatorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inspiration_comments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inspiration_post_likes" (
    "postId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inspiration_post_likes_pkey" PRIMARY KEY ("postId", "userId")
);

CREATE TABLE "inspiration_post_saves" (
    "postId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inspiration_post_saves_pkey" PRIMARY KEY ("postId", "userId")
);

CREATE TABLE "inspiration_follows" (
    "followerId" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inspiration_follows_pkey" PRIMARY KEY ("followerId", "creatorId")
);

CREATE TABLE "inspiration_blocks" (
    "blockerId" TEXT NOT NULL,
    "blockedId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inspiration_blocks_pkey" PRIMARY KEY ("blockerId", "blockedId")
);

CREATE TABLE "inspiration_reports" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "details" VARCHAR(1000),
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inspiration_reports_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inspiration_moderation_events" (
    "id" TEXT NOT NULL,
    "postId" TEXT,
    "moderatorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "note" VARCHAR(1000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inspiration_moderation_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "affiliate_products" (
    "id" TEXT NOT NULL,
    "productIdentifier" TEXT NOT NULL,
    "asin" TEXT,
    "name" TEXT NOT NULL,
    "merchant" TEXT NOT NULL DEFAULT 'Amazon.ca',
    "category" TEXT NOT NULL,
    "destinationUrl" TEXT NOT NULL,
    "trackingUrl" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "relatedBlogSlug" TEXT,
    "imageRightsSource" TEXT,
    "relatedCategories" TEXT NOT NULL DEFAULT '[]',
    "verificationStatus" TEXT NOT NULL DEFAULT 'unverified',
    "editorialStatus" TEXT NOT NULL DEFAULT 'pending',
    "lastVerifiedAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "affiliate_products_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inspiration_post_products" (
    "postId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inspiration_post_products_pkey" PRIMARY KEY ("postId", "productId")
);

CREATE TABLE "affiliate_product_articles" (
    "productId" TEXT NOT NULL,
    "articleId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "affiliate_product_articles_pkey" PRIMARY KEY ("productId", "articleId")
);

CREATE TABLE "inspiration_content_bundles" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "productId" TEXT,
    "articleId" TEXT,
    "relatedBlogSlug" TEXT,
    "postId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "caption" TEXT,
    "articleUpdateDraft" TEXT,
    "imagePrompt" TEXT,
    "imageAlt" TEXT,
    "shareTitle" TEXT,
    "shareDescription" TEXT,
    "imageRightsSource" TEXT,
    "discoverySource" TEXT,
    "scheduledFor" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "failureType" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "inspiration_content_bundles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "inspiration_posts_slug_key" ON "inspiration_posts"("slug");
CREATE UNIQUE INDEX "inspiration_posts_portfolioItemId_key" ON "inspiration_posts"("portfolioItemId");
CREATE INDEX "inspiration_posts_status_publishedAt_id_idx" ON "inspiration_posts"("status", "publishedAt" DESC, "id");
CREATE INDEX "inspiration_posts_authorId_createdAt_idx" ON "inspiration_posts"("authorId", "createdAt" DESC);
CREATE INDEX "inspiration_posts_category_status_publishedAt_idx" ON "inspiration_posts"("category", "status", "publishedAt" DESC);
CREATE INDEX "inspiration_posts_status_scheduledFor_idx" ON "inspiration_posts"("status", "scheduledFor");
CREATE INDEX "inspiration_comments_postId_status_createdAt_idx" ON "inspiration_comments"("postId", "status", "createdAt");
CREATE INDEX "inspiration_comments_authorId_createdAt_idx" ON "inspiration_comments"("authorId", "createdAt");
CREATE INDEX "inspiration_post_likes_userId_createdAt_idx" ON "inspiration_post_likes"("userId", "createdAt");
CREATE INDEX "inspiration_post_saves_userId_createdAt_idx" ON "inspiration_post_saves"("userId", "createdAt");
CREATE INDEX "inspiration_follows_creatorId_createdAt_idx" ON "inspiration_follows"("creatorId", "createdAt");
CREATE INDEX "inspiration_blocks_blockedId_createdAt_idx" ON "inspiration_blocks"("blockedId", "createdAt");
CREATE UNIQUE INDEX "inspiration_reports_postId_reporterId_key" ON "inspiration_reports"("postId", "reporterId");
CREATE INDEX "inspiration_reports_status_createdAt_idx" ON "inspiration_reports"("status", "createdAt");
CREATE INDEX "inspiration_moderation_events_postId_createdAt_idx" ON "inspiration_moderation_events"("postId", "createdAt");
CREATE INDEX "inspiration_moderation_events_moderatorId_createdAt_idx" ON "inspiration_moderation_events"("moderatorId", "createdAt");
CREATE UNIQUE INDEX "affiliate_products_productIdentifier_key" ON "affiliate_products"("productIdentifier");
CREATE UNIQUE INDEX "affiliate_products_asin_key" ON "affiliate_products"("asin");
CREATE INDEX "affiliate_products_active_editorialStatus_category_idx" ON "affiliate_products"("active", "editorialStatus", "category");
CREATE INDEX "affiliate_products_verificationStatus_updatedAt_idx" ON "affiliate_products"("verificationStatus", "updatedAt");
CREATE UNIQUE INDEX "inspiration_content_bundles_idempotencyKey_key" ON "inspiration_content_bundles"("idempotencyKey");
CREATE INDEX "inspiration_content_bundles_status_scheduledFor_idx" ON "inspiration_content_bundles"("status", "scheduledFor");
CREATE INDEX "inspiration_content_bundles_productId_createdAt_idx" ON "inspiration_content_bundles"("productId", "createdAt");

ALTER TABLE "inspiration_posts" ADD CONSTRAINT "inspiration_posts_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_posts" ADD CONSTRAINT "inspiration_posts_portfolioItemId_fkey" FOREIGN KEY ("portfolioItemId") REFERENCES "portfolio_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "inspiration_comments" ADD CONSTRAINT "inspiration_comments_postId_fkey" FOREIGN KEY ("postId") REFERENCES "inspiration_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_comments" ADD CONSTRAINT "inspiration_comments_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_post_likes" ADD CONSTRAINT "inspiration_post_likes_postId_fkey" FOREIGN KEY ("postId") REFERENCES "inspiration_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_post_likes" ADD CONSTRAINT "inspiration_post_likes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_post_saves" ADD CONSTRAINT "inspiration_post_saves_postId_fkey" FOREIGN KEY ("postId") REFERENCES "inspiration_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_post_saves" ADD CONSTRAINT "inspiration_post_saves_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_follows" ADD CONSTRAINT "inspiration_follows_followerId_fkey" FOREIGN KEY ("followerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_follows" ADD CONSTRAINT "inspiration_follows_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_blocks" ADD CONSTRAINT "inspiration_blocks_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_blocks" ADD CONSTRAINT "inspiration_blocks_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_reports" ADD CONSTRAINT "inspiration_reports_postId_fkey" FOREIGN KEY ("postId") REFERENCES "inspiration_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_reports" ADD CONSTRAINT "inspiration_reports_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_moderation_events" ADD CONSTRAINT "inspiration_moderation_events_postId_fkey" FOREIGN KEY ("postId") REFERENCES "inspiration_posts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "inspiration_moderation_events" ADD CONSTRAINT "inspiration_moderation_events_moderatorId_fkey" FOREIGN KEY ("moderatorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inspiration_post_products" ADD CONSTRAINT "inspiration_post_products_postId_fkey" FOREIGN KEY ("postId") REFERENCES "inspiration_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_post_products" ADD CONSTRAINT "inspiration_post_products_productId_fkey" FOREIGN KEY ("productId") REFERENCES "affiliate_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "affiliate_product_articles" ADD CONSTRAINT "affiliate_product_articles_productId_fkey" FOREIGN KEY ("productId") REFERENCES "affiliate_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "affiliate_product_articles" ADD CONSTRAINT "affiliate_product_articles_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "seo_articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inspiration_content_bundles" ADD CONSTRAINT "inspiration_content_bundles_productId_fkey" FOREIGN KEY ("productId") REFERENCES "affiliate_products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "inspiration_content_bundles" ADD CONSTRAINT "inspiration_content_bundles_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "seo_articles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "inspiration_content_bundles" ADD CONSTRAINT "inspiration_content_bundles_postId_fkey" FOREIGN KEY ("postId") REFERENCES "inspiration_posts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
