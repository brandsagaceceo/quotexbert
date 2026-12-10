-- REVIEW PROPOSAL ONLY. Requires the contractor customer, private saved-project,
-- and job financial-entry proposals. Do not execute against production without
-- explicit approval, migration-history review and a verified recovery point.
ALTER TABLE "saved_projects" ADD COLUMN "contractorQuotedValueCents" INTEGER;
ALTER TABLE "saved_projects" ADD CONSTRAINT "saved_projects_private_quote_value_check"
  CHECK ("contractorQuotedValueCents" IS NULL OR
         ("privateCustomerId" IS NOT NULL AND "contractorQuotedValueCents" BETWEEN 0 AND 1000000000));
ALTER TABLE "contractor_job_financial_entries" ALTER COLUMN "jobId" DROP NOT NULL;
ALTER TABLE "contractor_job_financial_entries" ADD COLUMN "savedProjectId" TEXT;
ALTER TABLE "contractor_job_financial_entries" ADD CONSTRAINT "contractor_job_financial_entries_savedProjectId_fkey"
  FOREIGN KEY ("savedProjectId") REFERENCES "saved_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "contractor_job_financial_entries" ADD CONSTRAINT "contractor_financial_entries_one_project_check"
  CHECK (("jobId" IS NOT NULL AND "savedProjectId" IS NULL) OR
         ("jobId" IS NULL AND "savedProjectId" IS NOT NULL));
ALTER TABLE "contractor_job_financial_entries" ADD CONSTRAINT "contractor_private_financial_entries_no_receipt_check"
  CHECK ("savedProjectId" IS NULL OR "receiptPath" IS NULL);
CREATE INDEX "contractor_job_financial_entries_contractorId_savedProjectI_idx"
  ON "contractor_job_financial_entries"("contractorId", "savedProjectId", "occurredOn");
