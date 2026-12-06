CREATE TABLE "universal_credit_wallets" (
    "id" TEXT NOT NULL,
    "contractorId" TEXT,
    "balanceCredits" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "universal_credit_wallets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "universal_credit_wallets_balanceCredits_check"
        CHECK ("balanceCredits" >= 0),
    CONSTRAINT "universal_credit_wallets_contractorId_fkey"
        FOREIGN KEY ("contractorId") REFERENCES "users"("id")
        ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "universal_credit_wallets_contractorId_key"
    ON "universal_credit_wallets"("contractorId");

CREATE TABLE "universal_credit_transactions" (
    "id" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'purchased',
    "creditsDelta" INTEGER NOT NULL,
    "purpose" TEXT,
    "leadId" TEXT,
    "usageId" TEXT,
    "purchaseId" TEXT,
    "refundOfTransactionId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "note" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "universal_credit_transactions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "universal_credit_transactions_creditsDelta_check"
        CHECK ("creditsDelta" <> 0),
    CONSTRAINT "universal_credit_transactions_walletId_fkey"
        FOREIGN KEY ("walletId") REFERENCES "universal_credit_wallets"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "universal_credit_transactions_refundOfTransactionId_fkey"
        FOREIGN KEY ("refundOfTransactionId") REFERENCES "universal_credit_transactions"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "universal_credit_transactions_idempotencyKey_key"
    ON "universal_credit_transactions"("idempotencyKey");
CREATE UNIQUE INDEX "universal_credit_transactions_refundOfTransactionId_key"
    ON "universal_credit_transactions"("refundOfTransactionId");
CREATE INDEX "universal_credit_transactions_walletId_createdAt_idx"
    ON "universal_credit_transactions"("walletId", "createdAt");
CREATE INDEX "universal_credit_transactions_walletId_source_createdAt_idx"
    ON "universal_credit_transactions"("walletId", "source", "createdAt");
CREATE INDEX "universal_credit_transactions_walletId_purpose_createdAt_idx"
    ON "universal_credit_transactions"("walletId", "purpose", "createdAt");
CREATE INDEX "universal_credit_transactions_leadId_idx"
    ON "universal_credit_transactions"("leadId");
CREATE INDEX "universal_credit_transactions_usageId_idx"
    ON "universal_credit_transactions"("usageId");
CREATE UNIQUE INDEX "universal_credit_transactions_walletId_usageId_kind_key"
    ON "universal_credit_transactions"("walletId", "usageId", "kind");
CREATE UNIQUE INDEX "universal_credit_transactions_purchaseId_key"
    ON "universal_credit_transactions"("purchaseId");
