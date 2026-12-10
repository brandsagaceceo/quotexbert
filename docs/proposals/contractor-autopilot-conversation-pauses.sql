-- REVIEW PROPOSAL ONLY. Do not execute against production without explicit
-- approval, schema/migration-history review, and a verified recovery point.
CREATE TABLE "contractor_autopilot_conversation_pauses" (
  "conversationId" TEXT NOT NULL,
  "contractorId" TEXT NOT NULL,
  "paused" BOOLEAN NOT NULL DEFAULT false,
  "revision" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contractor_autopilot_conversation_pauses_pkey" PRIMARY KEY ("conversationId"),
  CONSTRAINT "contractor_autopilot_conversation_pauses_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contractor_autopilot_conversation_pauses_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "contractor_autopilot_conversation_pauses_contractorId_idx" ON "contractor_autopilot_conversation_pauses"("contractorId");
