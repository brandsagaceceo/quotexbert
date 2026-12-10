-- REVIEW PROPOSAL ONLY. Do not execute against production without explicit
-- approval, schema/migration-history review, and a verified recovery point.
CREATE TABLE "contractor_quote_follow_ups" (
  "contractorId" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "note" VARCHAR(1000) NOT NULL DEFAULT '',
  "remindedFor" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contractor_quote_follow_ups_pkey" PRIMARY KEY ("contractorId", "quoteId"),
  CONSTRAINT "contractor_quote_follow_ups_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contractor_quote_follow_ups_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "contractor_quote_follow_ups_contractorId_dueAt_idx" ON "contractor_quote_follow_ups"("contractorId", "dueAt");
