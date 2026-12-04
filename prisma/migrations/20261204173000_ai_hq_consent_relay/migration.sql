ALTER TABLE "Lead"
ADD COLUMN "aiHqSubmissionId" TEXT,
ADD COLUMN "aiHqReviewConsentScope" TEXT,
ADD COLUMN "aiHqReviewConsentVersion" TEXT,
ADD COLUMN "aiHqReviewConsentAt" TIMESTAMP(3),
ADD COLUMN "aiHqDeliveredAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Lead_aiHqSubmissionId_key"
ON "Lead"("aiHqSubmissionId");

CREATE INDEX "Lead_aiHqReviewConsentAt_aiHqDeliveredAt_idx"
ON "Lead"("aiHqReviewConsentAt", "aiHqDeliveredAt");

CREATE TABLE "AiHqRelayNonce" (
    "nonce" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiHqRelayNonce_pkey" PRIMARY KEY ("nonce")
);

CREATE INDEX "AiHqRelayNonce_expiresAt_idx"
ON "AiHqRelayNonce"("expiresAt");
