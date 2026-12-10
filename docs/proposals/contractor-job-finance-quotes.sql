-- REVIEW PROPOSAL ONLY. Do not execute against production without explicit
-- approval, schema/migration-history review, and a verified recovery point.
CREATE TABLE "contractor_job_finance_quotes" (
  "contractorId" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contractor_job_finance_quotes_pkey" PRIMARY KEY ("contractorId", "jobId"),
  CONSTRAINT "contractor_job_finance_quotes_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contractor_job_finance_quotes_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contractor_job_finance_quotes_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "contractor_job_finance_quotes_quoteId_idx" ON "contractor_job_finance_quotes"("quoteId");
