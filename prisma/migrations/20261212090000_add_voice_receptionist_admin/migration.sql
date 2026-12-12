CREATE TABLE "voice_receptionist_settings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "businessInformation" TEXT NOT NULL,
  "greeting" TEXT NOT NULL,
  "privacyNotice" TEXT NOT NULL,
  "maxDurationSeconds" INTEGER NOT NULL,
  "monthlyBudgetUsdMicros" INTEGER NOT NULL,
  "estimatedRateUsdMicros" INTEGER NOT NULL,
  "retentionDays" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "voice_receptionist_settings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "voice_receptionist_settings_limits_check" CHECK (
    "maxDurationSeconds" BETWEEN 1 AND 3600 AND
    "monthlyBudgetUsdMicros" > 0 AND
    "estimatedRateUsdMicros" > 0 AND
    "retentionDays" BETWEEN 1 AND 365
  )
);

CREATE TABLE "voice_receptionist_calls" (
  "id" TEXT NOT NULL,
  "providerCallHash" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL,
  "endedAt" TIMESTAMP(3),
  "estimatedCostUsdMicros" INTEGER,
  "recordConsent" BOOLEAN NOT NULL,
  "recordConsentAt" TIMESTAMP(3) NOT NULL,
  "summaryConsent" BOOLEAN NOT NULL DEFAULT false,
  "summaryConsentAt" TIMESTAMP(3),
  "summary" TEXT,
  "callbackConsent" BOOLEAN NOT NULL DEFAULT false,
  "callbackConsentAt" TIMESTAMP(3),
  "callbackNumber" TEXT,
  "callbackReason" TEXT,
  "humanFollowUpRequested" BOOLEAN NOT NULL DEFAULT false,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "voice_receptionist_calls_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "voice_receptionist_call_record_consent_check" CHECK ("recordConsent" AND "recordConsentAt" >= "startedAt" AND ("endedAt" IS NULL OR "recordConsentAt" <= "endedAt")),
  CONSTRAINT "voice_receptionist_call_role_check" CHECK ("role" IN ('homeowner', 'contractor')),
  CONSTRAINT "voice_receptionist_call_summary_consent_check" CHECK (
    ("summaryConsent" AND "summary" IS NOT NULL AND "summaryConsentAt" IS NOT NULL AND "summaryConsentAt" >= "startedAt" AND ("endedAt" IS NULL OR "summaryConsentAt" <= "endedAt")) OR
    (NOT "summaryConsent" AND "summary" IS NULL AND "summaryConsentAt" IS NULL)
  ),
  CONSTRAINT "voice_receptionist_call_callback_consent_check" CHECK (
    ("callbackConsent" AND "callbackNumber" IS NOT NULL AND "callbackReason" IS NOT NULL AND "callbackConsentAt" IS NOT NULL AND "callbackConsentAt" >= "startedAt" AND ("endedAt" IS NULL OR "callbackConsentAt" <= "endedAt")) OR
    (NOT "callbackConsent" AND "callbackNumber" IS NULL AND "callbackReason" IS NULL AND "callbackConsentAt" IS NULL)
  ),
  CONSTRAINT "voice_receptionist_call_cost_check" CHECK ("estimatedCostUsdMicros" IS NULL OR "estimatedCostUsdMicros" >= 0),
  CONSTRAINT "voice_receptionist_call_ended_check" CHECK ("endedAt" IS NULL OR "endedAt" >= "startedAt"),
  CONSTRAINT "voice_receptionist_call_expiry_check" CHECK ("expiresAt" > "startedAt")
);

CREATE UNIQUE INDEX "voice_receptionist_calls_providerCallHash_key" ON "voice_receptionist_calls"("providerCallHash");
CREATE INDEX "voice_receptionist_calls_startedAt_idx" ON "voice_receptionist_calls"("startedAt");
CREATE INDEX "voice_receptionist_calls_expiresAt_idx" ON "voice_receptionist_calls"("expiresAt");
