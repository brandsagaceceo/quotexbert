-- REVIEW PROPOSAL ONLY. Do not execute against production without explicit
-- approval, schema/migration-history review, and a verified recovery point.
CREATE TABLE "contractor_job_financial_entries" (
  "id" TEXT NOT NULL,
  "contractorId" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "basis" VARCHAR(16) NOT NULL DEFAULT 'actual',
  "category" VARCHAR(24) NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "description" VARCHAR(250) NOT NULL,
  "occurredOn" DATE NOT NULL,
  "merchant" VARCHAR(200),
  "subtotalCents" INTEGER,
  "taxCents" INTEGER,
  "receiptPath" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contractor_job_financial_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contractor_job_financial_entries_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contractor_job_financial_entries_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "contractor_job_financial_entries_contractorId_jobId_occurre_idx" ON "contractor_job_financial_entries"("contractorId", "jobId", "occurredOn");
