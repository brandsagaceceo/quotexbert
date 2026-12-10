-- REVIEW PROPOSAL ONLY. Requires the contractor financial-entry proposal.
-- Do not apply to production without explicit approval, migration-history
-- review and a verified recovery point. The registry deliberately has no
-- cascading foreign keys, so cleanup remains possible after parent deletion.
CREATE TABLE "contractor_receipt_objects" (
  "pathname" TEXT NOT NULL,
  "contractorId" TEXT NOT NULL,
  "entryId" TEXT NOT NULL,
  "state" VARCHAR(16) NOT NULL DEFAULT 'pending',
  "nextCheckAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contractor_receipt_objects_pkey" PRIMARY KEY ("pathname"),
  CONSTRAINT "contractor_receipt_objects_state_check" CHECK ("state" IN ('pending', 'attached', 'deleting'))
);
CREATE INDEX "contractor_receipt_objects_nextCheckAt_idx" ON "contractor_receipt_objects"("nextCheckAt");
CREATE INDEX "contractor_job_financial_entries_receiptPath_idx" ON "contractor_job_financial_entries"("receiptPath");
