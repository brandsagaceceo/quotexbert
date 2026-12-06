CREATE TABLE "contractor_autopilot_settings" (
    "contractorId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "autoReplyEnabled" BOOLEAN NOT NULL DEFAULT false,
    "qualificationQuestionsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "profileAnswersEnabled" BOOLEAN NOT NULL DEFAULT false,
    "consultationOffersEnabled" BOOLEAN NOT NULL DEFAULT false,
    "preliminaryQuoteDraftsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "responseTone" TEXT NOT NULL DEFAULT 'professional',
    "timeZone" TEXT NOT NULL DEFAULT 'America/Toronto',
    "businessHours" JSONB,
    "dailyCreditLimit" INTEGER,
    "monthlyCreditLimit" INTEGER,
    "allowUniversalCreditFallback" BOOLEAN NOT NULL DEFAULT false,
    "hourlyRateCents" INTEGER,
    "minimumCalloutFeeCents" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contractor_autopilot_settings_pkey" PRIMARY KEY ("contractorId"),
    CONSTRAINT "contractor_autopilot_settings_daily_limit_check"
        CHECK ("dailyCreditLimit" IS NULL OR "dailyCreditLimit" > 0),
    CONSTRAINT "contractor_autopilot_settings_monthly_limit_check"
        CHECK ("monthlyCreditLimit" IS NULL OR "monthlyCreditLimit" > 0),
    CONSTRAINT "contractor_autopilot_settings_hourly_rate_check"
        CHECK ("hourlyRateCents" IS NULL OR "hourlyRateCents" > 0),
    CONSTRAINT "contractor_autopilot_settings_callout_fee_check"
        CHECK ("minimumCalloutFeeCents" IS NULL OR "minimumCalloutFeeCents" >= 0)
);

CREATE TABLE "contractor_autopilot_runs" (
    "id" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "inboundMessageId" TEXT NOT NULL,
    "replyMessageId" TEXT,
    "requestId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'processing',
    "handoffReason" TEXT,
    "creditsCharged" INTEGER NOT NULL DEFAULT 0,
    "quoteId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contractor_autopilot_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "contractor_autopilot_runs_credits_check"
        CHECK ("creditsCharged" >= 0)
);

CREATE UNIQUE INDEX "contractor_autopilot_runs_inboundMessageId_key"
    ON "contractor_autopilot_runs"("inboundMessageId");
CREATE UNIQUE INDEX "contractor_autopilot_runs_replyMessageId_key"
    ON "contractor_autopilot_runs"("replyMessageId");
CREATE UNIQUE INDEX "contractor_autopilot_runs_requestId_key"
    ON "contractor_autopilot_runs"("requestId");
CREATE INDEX "contractor_autopilot_runs_contractorId_createdAt_idx"
    ON "contractor_autopilot_runs"("contractorId", "createdAt");
CREATE INDEX "contractor_autopilot_runs_conversationId_createdAt_idx"
    ON "contractor_autopilot_runs"("conversationId", "createdAt");

ALTER TABLE "contractor_autopilot_settings"
    ADD CONSTRAINT "contractor_autopilot_settings_contractorId_fkey"
    FOREIGN KEY ("contractorId") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "contractor_autopilot_runs"
    ADD CONSTRAINT "contractor_autopilot_runs_contractorId_fkey"
    FOREIGN KEY ("contractorId") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "contractor_autopilot_runs"
    ADD CONSTRAINT "contractor_autopilot_runs_conversationId_fkey"
    FOREIGN KEY ("conversationId") REFERENCES "conversations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "contractor_autopilot_runs"
    ADD CONSTRAINT "contractor_autopilot_runs_inboundMessageId_fkey"
    FOREIGN KEY ("inboundMessageId") REFERENCES "conversation_messages"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "contractor_autopilot_runs"
    ADD CONSTRAINT "contractor_autopilot_runs_replyMessageId_fkey"
    FOREIGN KEY ("replyMessageId") REFERENCES "conversation_messages"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
