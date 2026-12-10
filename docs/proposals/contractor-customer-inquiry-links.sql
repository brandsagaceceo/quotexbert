-- REVIEW PROPOSAL ONLY. Do not execute against production without explicit
-- approval, schema/migration-history review, and a verified recovery point.
CREATE TABLE "contractor_customer_inquiry_links" (
  "tokenHash" VARCHAR(64) NOT NULL,
  "contractorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  CONSTRAINT "contractor_customer_inquiry_links_pkey" PRIMARY KEY ("tokenHash"),
  CONSTRAINT "contractor_customer_inquiry_links_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "contractor_customer_inquiry_links_contractorId_createdAt_idx" ON "contractor_customer_inquiry_links"("contractorId", "createdAt");
