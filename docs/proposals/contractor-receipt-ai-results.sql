-- REVIEW PROPOSAL ONLY. Do not execute against production without explicit
-- approval, schema/migration-history review, and a verified recovery point.
CREATE TABLE "contractor_receipt_ai_results" (
  "contractorId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "entryId" TEXT NOT NULL,
  "receiptVersion" TEXT NOT NULL,
  "suggestions" JSONB NOT NULL,
  "creditsCharged" INTEGER NOT NULL,
  "remainingCredits" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contractor_receipt_ai_results_pkey" PRIMARY KEY ("contractorId", "requestId"),
  CONSTRAINT "contractor_receipt_ai_results_entryId_fkey" FOREIGN KEY ("entryId")
    REFERENCES "contractor_job_financial_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "contractor_receipt_ai_results_expiresAt_idx" ON "contractor_receipt_ai_results"("expiresAt");
CREATE INDEX "contractor_receipt_ai_results_entryId_idx" ON "contractor_receipt_ai_results"("entryId");
