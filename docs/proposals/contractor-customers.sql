-- REVIEW PROPOSAL ONLY. Do not execute against production without explicit
-- approval, schema/migration-history review, and a verified recovery point.
CREATE TABLE "contractor_customers" (
  "id" TEXT NOT NULL,
  "contractorId" TEXT NOT NULL,
  "homeownerId" TEXT,
  "name" VARCHAR(120) NOT NULL,
  "email" VARCHAR(254),
  "phone" VARCHAR(40),
  "source" VARCHAR(24) NOT NULL,
  "status" VARCHAR(24) NOT NULL DEFAULT 'new',
  "notes" TEXT NOT NULL DEFAULT '',
  "nextFollowUpAt" TIMESTAMP(3),
  "followUpRemindedFor" TIMESTAMP(3),
  "inquiryConsentAt" TIMESTAMP(3),
  "inquiryConsentVersion" VARCHAR(64),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contractor_customers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contractor_customers_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contractor_customers_homeownerId_fkey" FOREIGN KEY ("homeownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "contractor_customers_contractorId_homeownerId_key" ON "contractor_customers"("contractorId", "homeownerId");
CREATE INDEX "contractor_customers_contractorId_updatedAt_idx" ON "contractor_customers"("contractorId", "updatedAt");
CREATE INDEX "contractor_customers_contractorId_nextFollowUpAt_idx" ON "contractor_customers"("contractorId", "nextFollowUpAt");
