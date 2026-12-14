CREATE TABLE "marketing_inquiries" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "requestKey" TEXT NOT NULL,
  "companyName" TEXT NOT NULL,
  "contactName" TEXT NOT NULL,
  "contactEmail" TEXT NOT NULL,
  "businessCategory" TEXT NOT NULL,
  "serviceArea" TEXT NOT NULL,
  "audience" TEXT NOT NULL,
  "placements" TEXT NOT NULL,
  "budget" TEXT NOT NULL,
  "details" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'submitted',
  "followUpAt" TIMESTAMP(3),
  "proposedPackage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "marketing_inquiries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketing_inquiries_category_check" CHECK ("businessCategory" IN ('manufacturer', 'supplier', 'retailer', 'equipment_rental', 'workwear', 'other_non_competing')),
  CONSTRAINT "marketing_inquiries_audience_check" CHECK ("audience" IN ('contractors', 'homeowners', 'both')),
  CONSTRAINT "marketing_inquiries_status_check" CHECK ("status" IN ('submitted', 'reviewing', 'contacted', 'declined', 'closed')),
  CONSTRAINT "marketing_inquiries_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "marketing_inquiries_requestKey_key" ON "marketing_inquiries"("requestKey");
CREATE INDEX "marketing_inquiries_ownerId_createdAt_idx" ON "marketing_inquiries"("ownerId", "createdAt");
CREATE INDEX "marketing_inquiries_status_followUpAt_idx" ON "marketing_inquiries"("status", "followUpAt");

CREATE TABLE "marketing_inquiry_images" (
  "id" TEXT NOT NULL,
  "inquiryId" TEXT NOT NULL,
  "imagePath" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "permissionConfirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewStatus" TEXT NOT NULL DEFAULT 'pending',
  "reviewedAt" TIMESTAMP(3),
  "reviewedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "marketing_inquiry_images_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketing_inquiry_images_review_status_check" CHECK ("reviewStatus" IN ('pending', 'approved', 'rejected')),
  CONSTRAINT "marketing_inquiry_images_kind_check" CHECK ("kind" IN ('logo', 'creative')),
  CONSTRAINT "marketing_inquiry_images_review_audit_check" CHECK (
    ("reviewStatus" = 'pending' AND "reviewedAt" IS NULL AND "reviewedBy" IS NULL) OR
    ("reviewStatus" IN ('approved', 'rejected') AND "reviewedAt" IS NOT NULL AND "reviewedBy" IS NOT NULL)
  ),
  CONSTRAINT "marketing_inquiry_images_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "marketing_inquiries"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "marketing_inquiry_images_imagePath_key" ON "marketing_inquiry_images"("imagePath");
CREATE INDEX "marketing_inquiry_images_inquiryId_createdAt_idx" ON "marketing_inquiry_images"("inquiryId", "createdAt");

CREATE TABLE "marketing_inquiry_activities" (
  "id" TEXT NOT NULL,
  "inquiryId" TEXT NOT NULL,
  "adminId" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "marketing_inquiry_activities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketing_inquiry_activities_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "marketing_inquiries"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "marketing_inquiry_activities_inquiryId_createdAt_idx" ON "marketing_inquiry_activities"("inquiryId", "createdAt");
