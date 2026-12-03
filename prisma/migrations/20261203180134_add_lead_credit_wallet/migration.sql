ALTER TABLE "leads"
ADD COLUMN "isVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "verifiedAt" TIMESTAMP(3),
ADD COLUMN "verifiedById" TEXT;

CREATE TABLE "lead_credit_wallets" (
    "id" TEXT NOT NULL,
    "contractorId" TEXT,
    "purchasedBalance" INTEGER NOT NULL DEFAULT 0,
    "promotionalBalance" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "lead_credit_wallets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "lead_credit_ledger_entries" (
    "id" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "referenceId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lead_credit_ledger_entries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "lead_credit_unlocks" (
    "id" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "leadId" TEXT,
    "creditCost" INTEGER NOT NULL,
    "purchasedCredits" INTEGER NOT NULL,
    "promotionalCredits" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "refundedAt" TIMESTAMP(3),
    "refundReason" TEXT,
    "refundReviewedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lead_credit_unlocks_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "lead_credit_wallets"
ADD CONSTRAINT "lead_credit_wallets_nonnegative_balances_check"
CHECK ("purchasedBalance" >= 0 AND "promotionalBalance" >= 0);

ALTER TABLE "lead_credit_ledger_entries"
ADD CONSTRAINT "lead_credit_ledger_entries_valid_bucket_check"
CHECK ("bucket" IN ('purchased', 'promotional'));

ALTER TABLE "lead_credit_ledger_entries"
ADD CONSTRAINT "lead_credit_ledger_entries_nonzero_amount_check"
CHECK ("amount" <> 0);

ALTER TABLE "lead_credit_unlocks"
ADD CONSTRAINT "lead_credit_unlocks_valid_credit_split_check"
CHECK (
    "creditCost" > 0
    AND "purchasedCredits" >= 0
    AND "promotionalCredits" >= 0
    AND "purchasedCredits" + "promotionalCredits" = "creditCost"
);

CREATE UNIQUE INDEX "lead_credit_wallets_contractorId_key"
ON "lead_credit_wallets"("contractorId");

CREATE UNIQUE INDEX "lead_credit_ledger_entries_idempotencyKey_key"
ON "lead_credit_ledger_entries"("idempotencyKey");

CREATE INDEX "lead_credit_ledger_entries_walletId_createdAt_idx"
ON "lead_credit_ledger_entries"("walletId", "createdAt");

CREATE INDEX "lead_credit_ledger_entries_referenceId_idx"
ON "lead_credit_ledger_entries"("referenceId");

CREATE UNIQUE INDEX "lead_credit_unlocks_walletId_leadId_key"
ON "lead_credit_unlocks"("walletId", "leadId");

CREATE INDEX "lead_credit_unlocks_leadId_status_idx"
ON "lead_credit_unlocks"("leadId", "status");

ALTER TABLE "lead_credit_wallets"
ADD CONSTRAINT "lead_credit_wallets_contractorId_fkey"
FOREIGN KEY ("contractorId") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "lead_credit_ledger_entries"
ADD CONSTRAINT "lead_credit_ledger_entries_walletId_fkey"
FOREIGN KEY ("walletId") REFERENCES "lead_credit_wallets"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "lead_credit_unlocks"
ADD CONSTRAINT "lead_credit_unlocks_walletId_fkey"
FOREIGN KEY ("walletId") REFERENCES "lead_credit_wallets"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "lead_credit_unlocks"
ADD CONSTRAINT "lead_credit_unlocks_leadId_fkey"
FOREIGN KEY ("leadId") REFERENCES "leads"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
