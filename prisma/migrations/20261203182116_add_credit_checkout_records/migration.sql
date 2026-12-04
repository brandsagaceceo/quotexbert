CREATE TABLE "lead_credit_purchases" (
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
    CONSTRAINT "lead_credit_purchases_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lead_credit_purchases_valid_amount_check"
        CHECK ("credits" > 0 AND "amountCents" > 0 AND length("currency") = 3)
);

CREATE TABLE "contractor_trade_checkout_attempts" (
    "id" TEXT NOT NULL,
    "contractorId" TEXT,
    "category" TEXT NOT NULL,
    "stripePriceId" TEXT NOT NULL,
    "monthlyAmountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "trialDays" INTEGER NOT NULL DEFAULT 7,
    "promotionalCredits" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT NOT NULL,
    "pendingTradeKey" TEXT,
    "checkoutSessionId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "contractor_trade_checkout_attempts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "contractor_trade_checkout_attempts_valid_terms_check"
        CHECK ("monthlyAmountCents" > 0 AND length("currency") = 3 AND "trialDays" IN (0, 7) AND "promotionalCredits" >= 0)
);

ALTER TABLE "contractor_subscriptions"
ADD COLUMN "billingModel" TEXT NOT NULL DEFAULT 'legacy';

ALTER TABLE "contractor_subscriptions"
ADD CONSTRAINT "contractor_subscriptions_valid_billing_model_check"
CHECK ("billingModel" IN ('legacy', 'per_trade'));

CREATE UNIQUE INDEX "lead_credit_purchases_idempotencyKey_key"
ON "lead_credit_purchases"("idempotencyKey");
CREATE UNIQUE INDEX "lead_credit_purchases_checkoutSessionId_key"
ON "lead_credit_purchases"("checkoutSessionId");
CREATE UNIQUE INDEX "lead_credit_purchases_stripePaymentIntentId_key"
ON "lead_credit_purchases"("stripePaymentIntentId");
CREATE INDEX "lead_credit_purchases_contractorId_status_createdAt_idx"
ON "lead_credit_purchases"("contractorId", "status", "createdAt");

CREATE UNIQUE INDEX "contractor_trade_checkout_attempts_idempotencyKey_key"
ON "contractor_trade_checkout_attempts"("idempotencyKey");
CREATE UNIQUE INDEX "contractor_trade_checkout_attempts_checkoutSessionId_key"
ON "contractor_trade_checkout_attempts"("checkoutSessionId");
CREATE INDEX "contractor_trade_checkout_attempts_contractorId_category_status_idx"
ON "contractor_trade_checkout_attempts"("contractorId", "category", "status");
CREATE UNIQUE INDEX "contractor_trade_checkout_attempts_pendingTradeKey_key"
ON "contractor_trade_checkout_attempts"("pendingTradeKey");

ALTER TABLE "lead_credit_purchases"
ADD CONSTRAINT "lead_credit_purchases_contractorId_fkey"
FOREIGN KEY ("contractorId") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "contractor_trade_checkout_attempts"
ADD CONSTRAINT "contractor_trade_checkout_attempts_contractorId_fkey"
FOREIGN KEY ("contractorId") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
