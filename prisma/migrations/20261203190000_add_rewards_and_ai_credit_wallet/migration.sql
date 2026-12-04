CREATE TABLE "ai_credit_wallets" (
    "id" TEXT NOT NULL,
    "contractorId" TEXT,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ai_credit_wallets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_credit_wallets_valid_balance_check" CHECK ("balance" >= 0)
);

CREATE TABLE "ai_credit_ledger_entries" (
    "id" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "action" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "referenceId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_credit_ledger_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_credit_ledger_entries_nonzero_amount_check" CHECK ("amount" <> 0)
);

CREATE TABLE "ai_credit_purchases" (
    "id" TEXT NOT NULL,
    "contractorId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "checkoutSessionId" TEXT,
    "stripePaymentIntentId" TEXT,
    "packageId" TEXT NOT NULL,
    "stripePriceId" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "failureReason" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ai_credit_purchases_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_credit_purchases_valid_amount_check"
        CHECK ("credits" > 0 AND "amountCents" > 0 AND length("currency") = 3)
);

CREATE UNIQUE INDEX "ai_credit_wallets_contractorId_key"
ON "ai_credit_wallets"("contractorId");
CREATE UNIQUE INDEX "ai_credit_ledger_entries_idempotencyKey_key"
ON "ai_credit_ledger_entries"("idempotencyKey");
CREATE INDEX "ai_credit_ledger_entries_walletId_createdAt_idx"
ON "ai_credit_ledger_entries"("walletId", "createdAt");
CREATE INDEX "ai_credit_ledger_entries_referenceId_idx"
ON "ai_credit_ledger_entries"("referenceId");
CREATE UNIQUE INDEX "ai_credit_purchases_idempotencyKey_key"
ON "ai_credit_purchases"("idempotencyKey");
CREATE UNIQUE INDEX "ai_credit_purchases_checkoutSessionId_key"
ON "ai_credit_purchases"("checkoutSessionId");
CREATE UNIQUE INDEX "ai_credit_purchases_stripePaymentIntentId_key"
ON "ai_credit_purchases"("stripePaymentIntentId");
CREATE INDEX "ai_credit_purchases_contractorId_status_createdAt_idx"
ON "ai_credit_purchases"("contractorId", "status", "createdAt");

ALTER TABLE "ai_credit_wallets"
ADD CONSTRAINT "ai_credit_wallets_contractorId_fkey"
FOREIGN KEY ("contractorId") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ai_credit_ledger_entries"
ADD CONSTRAINT "ai_credit_ledger_entries_walletId_fkey"
FOREIGN KEY ("walletId") REFERENCES "ai_credit_wallets"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ai_credit_purchases"
ADD CONSTRAINT "ai_credit_purchases_contractorId_fkey"
FOREIGN KEY ("contractorId") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
