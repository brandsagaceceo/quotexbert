-- REVIEW PROPOSAL ONLY: upgrade an existing appointment table created from
-- the older proposal. Do not execute without explicit approval,
-- migration-history review and a verified recovery point.
ALTER TABLE "contractor_customer_appointments" ADD COLUMN "confirmationRevision" INTEGER NOT NULL DEFAULT 0;
