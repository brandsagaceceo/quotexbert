ALTER TABLE "lead_credit_transactions"
    ADD COLUMN "source" TEXT NOT NULL DEFAULT 'legacy';

CREATE INDEX "lead_credit_transactions_walletId_source_createdAt_idx"
    ON "lead_credit_transactions"("walletId", "source", "createdAt");

ALTER TABLE "ai_credit_transactions"
    ADD COLUMN "source" TEXT NOT NULL DEFAULT 'legacy';

CREATE INDEX "ai_credit_transactions_walletId_source_createdAt_idx"
    ON "ai_credit_transactions"("walletId", "source", "createdAt");
