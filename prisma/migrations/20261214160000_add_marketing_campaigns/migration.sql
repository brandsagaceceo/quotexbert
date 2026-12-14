CREATE TABLE "marketing_ad_settings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "frequency" INTEGER NOT NULL DEFAULT 7,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "marketing_ad_settings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketing_ad_settings_frequency_check" CHECK ("frequency" BETWEEN 6 AND 8)
);

CREATE TABLE "marketing_campaigns" (
  "id" TEXT NOT NULL,
  "inquiryId" TEXT NOT NULL,
  "imageId" TEXT,
  "articleId" TEXT NOT NULL,
  "productId" TEXT,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "placements" TEXT NOT NULL,
  "audience" TEXT NOT NULL,
  "specialty" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "approvedAt" TIMESTAMP(3),
  "approvedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "marketing_campaigns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketing_campaigns_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "marketing_inquiries"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "marketing_campaigns_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "marketing_inquiry_images"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "marketing_campaigns_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "seo_articles"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "marketing_campaigns_productId_fkey" FOREIGN KEY ("productId") REFERENCES "affiliate_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "marketing_campaigns_kind_check" CHECK ("kind" IN ('affiliate', 'sponsored_article', 'local_business', 'supplier', 'manufacturer', 'retailer', 'equipment_rental', 'workwear')),
  CONSTRAINT "marketing_campaigns_audience_check" CHECK ("audience" IN ('contractors', 'homeowners', 'both')),
  CONSTRAINT "marketing_campaigns_dates_check" CHECK ("endsAt" > "startsAt"),
  CONSTRAINT "marketing_campaigns_status_check" CHECK (
    ("status" = 'draft' AND NOT "enabled" AND "approvedAt" IS NULL AND "approvedBy" IS NULL) OR
    ("status" = 'approved' AND "approvedAt" IS NOT NULL AND "approvedBy" IS NOT NULL) OR
    ("status" = 'rejected' AND NOT "enabled" AND "approvedAt" IS NULL AND "approvedBy" IS NULL)
  ),
  CONSTRAINT "marketing_campaigns_affiliate_check" CHECK ("kind" <> 'affiliate' OR "productId" IS NOT NULL)
);
CREATE INDEX "marketing_campaigns_status_enabled_startsAt_endsAt_idx" ON "marketing_campaigns"("status", "enabled", "startsAt", "endsAt");
CREATE INDEX "marketing_campaigns_inquiryId_createdAt_idx" ON "marketing_campaigns"("inquiryId", "createdAt");

CREATE TABLE "marketing_ad_event_receipts" (
  "id" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "marketing_ad_event_receipts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "marketing_ad_event_receipts_createdAt_idx" ON "marketing_ad_event_receipts"("createdAt");
