-- REVIEW PROPOSAL ONLY. Do not execute against production without explicit
-- approval, schema/migration-history review, and a verified recovery point.
ALTER TABLE "contractor_customers"
  ADD COLUMN "inquiryConsentAt" TIMESTAMP(3),
  ADD COLUMN "inquiryConsentVersion" VARCHAR(64);
