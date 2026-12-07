CREATE TABLE "contractor_monthly_credit_topups" (
    "id" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "priceCad" INTEGER NOT NULL,
    "totalCredits" INTEGER NOT NULL,
    "leadCredits" INTEGER NOT NULL,
    "aiCredits" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "consentVersion" TEXT NOT NULL,
    "stripeCheckoutSessionId" TEXT,
    "stripeSubscriptionId" TEXT,
    "billingPeriodEnd" TIMESTAMP(3),
    "latestInvoiceId" TEXT,
    "lastPaymentFailedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contractor_monthly_credit_topups_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "contractor_monthly_credit_topups_stripeCheckoutSessionId_key" ON "contractor_monthly_credit_topups"("stripeCheckoutSessionId");
CREATE UNIQUE INDEX "contractor_monthly_credit_topups_stripeSubscriptionId_key" ON "contractor_monthly_credit_topups"("stripeSubscriptionId");
CREATE INDEX "contractor_monthly_credit_topups_contractorId_status_idx" ON "contractor_monthly_credit_topups"("contractorId", "status");
CREATE UNIQUE INDEX "contractor_monthly_credit_topups_one_open_per_contractor" ON "contractor_monthly_credit_topups"("contractorId") WHERE "status" NOT IN ('canceled', 'checkout_failed');

ALTER TABLE "contractor_monthly_credit_topups" ADD CONSTRAINT "contractor_monthly_credit_topups_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "contractor_monthly_credit_topups" ADD CONSTRAINT "contractor_monthly_credit_topups_credit_allocation_check" CHECK ("leadCredits" >= 0 AND "aiCredits" >= 0 AND "leadCredits" + "aiCredits" = "totalCredits");
ALTER TABLE "contractor_monthly_credit_topups" ADD CONSTRAINT "contractor_monthly_credit_topups_package_check" CHECK (
    ("priceCad" = 25 AND "totalCredits" = 2500) OR
    ("priceCad" = 50 AND "totalCredits" = 5000) OR
    ("priceCad" = 100 AND "totalCredits" = 10000) OR
    ("priceCad" = 250 AND "totalCredits" = 25000) OR
    ("priceCad" = 500 AND "totalCredits" = 50000)
);
