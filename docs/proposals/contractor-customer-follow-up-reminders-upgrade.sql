-- REVIEW PROPOSAL ONLY. For an isolated database created from the older
-- contractor-customers proposal. Do not execute against production without
-- explicit approval, schema/migration-history review and a verified recovery point.
ALTER TABLE "contractor_customers" ADD COLUMN "followUpRemindedFor" TIMESTAMP(3);
