CREATE TABLE "lead_credit_wallets" (
    "id" TEXT NOT NULL,
    "contractorId" TEXT,
    "balanceCredits" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "lead_credit_wallets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lead_credit_wallets_balanceCredits_check" CHECK ("balanceCredits" >= 0),
    CONSTRAINT "lead_credit_wallets_contractorId_fkey"
        FOREIGN KEY ("contractorId") REFERENCES "users"("id")
        ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "lead_credit_wallets_contractorId_key"
    ON "lead_credit_wallets"("contractorId");

CREATE TABLE "lead_credit_transactions" (
    "id" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "creditsDelta" INTEGER NOT NULL,
    "leadId" TEXT,
    "refundOfTransactionId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "note" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lead_credit_transactions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lead_credit_transactions_creditsDelta_check" CHECK ("creditsDelta" <> 0),
    CONSTRAINT "lead_credit_transactions_walletId_fkey"
        FOREIGN KEY ("walletId") REFERENCES "lead_credit_wallets"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "lead_credit_transactions_idempotencyKey_key"
    ON "lead_credit_transactions"("idempotencyKey");
CREATE UNIQUE INDEX "lead_credit_transactions_refundOfTransactionId_key"
    ON "lead_credit_transactions"("refundOfTransactionId");
CREATE INDEX "lead_credit_transactions_walletId_createdAt_idx"
    ON "lead_credit_transactions"("walletId", "createdAt");
CREATE INDEX "lead_credit_transactions_walletId_leadId_kind_idx"
    ON "lead_credit_transactions"("walletId", "leadId", "kind");
CREATE INDEX "lead_credit_transactions_leadId_idx"
    ON "lead_credit_transactions"("leadId");

CREATE TABLE "ai_credit_wallets" (
    "id" TEXT NOT NULL,
    "contractorId" TEXT,
    "balanceCredits" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ai_credit_wallets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_credit_wallets_balanceCredits_check" CHECK ("balanceCredits" >= 0),
    CONSTRAINT "ai_credit_wallets_contractorId_fkey"
        FOREIGN KEY ("contractorId") REFERENCES "users"("id")
        ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ai_credit_wallets_contractorId_key"
    ON "ai_credit_wallets"("contractorId");

CREATE TABLE "ai_credit_transactions" (
    "id" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "creditsDelta" INTEGER NOT NULL,
    "usageId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "provider" TEXT,
    "model" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "actualCostMicros" BIGINT,
    "note" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_credit_transactions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_credit_transactions_creditsDelta_check" CHECK ("creditsDelta" <> 0),
    CONSTRAINT "ai_credit_transactions_walletId_fkey"
        FOREIGN KEY ("walletId") REFERENCES "ai_credit_wallets"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ai_credit_transactions_idempotencyKey_key"
    ON "ai_credit_transactions"("idempotencyKey");
CREATE UNIQUE INDEX "ai_credit_transactions_walletId_usageId_kind_key"
    ON "ai_credit_transactions"("walletId", "usageId", "kind");
CREATE INDEX "ai_credit_transactions_walletId_createdAt_idx"
    ON "ai_credit_transactions"("walletId", "createdAt");
CREATE INDEX "ai_credit_transactions_usageId_idx"
    ON "ai_credit_transactions"("usageId");
