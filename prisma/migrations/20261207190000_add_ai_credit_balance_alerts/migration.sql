ALTER TABLE "contractor_autopilot_settings"
    ADD COLUMN "notifyLowCreditAt25" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "notifyLowCreditAt10" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "notifyLowCreditAtZero" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "notifyLowCreditEmail" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "ai_credit_alert_deliveries" (
    "id" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "allowancePeriodId" TEXT NOT NULL,
    "thresholdPercent" INTEGER NOT NULL,
    "emailAttemptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_credit_alert_deliveries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_credit_alert_deliveries_thresholdPercent_check"
        CHECK ("thresholdPercent" IN (0, 10, 25)),
    CONSTRAINT "ai_credit_alert_deliveries_contractorId_fkey"
        FOREIGN KEY ("contractorId") REFERENCES "users"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ai_credit_alert_deliveries_contractor_period_threshold_key"
    ON "ai_credit_alert_deliveries"("contractorId", "allowancePeriodId", "thresholdPercent");

CREATE INDEX "ai_credit_alert_deliveries_contractorId_createdAt_idx"
    ON "ai_credit_alert_deliveries"("contractorId", "createdAt");
