CREATE TABLE "contractor_ai_task_approvals" (
    "taskId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "operationType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "requestSnapshot" JSONB NOT NULL,
    "settingsRevision" INTEGER NOT NULL,
    "model" TEXT NOT NULL,
    "maxCredits" INTEGER NOT NULL,
    "availableCredits" INTEGER NOT NULL,
    "maxOutputTokens" INTEGER NOT NULL,
    "fundingPlan" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "creditsCharged" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contractor_ai_task_approvals_pkey" PRIMARY KEY ("taskId")
);

ALTER TABLE "quotes" ADD COLUMN "aiTaskApprovalId" TEXT;

CREATE UNIQUE INDEX "quotes_aiTaskApprovalId_key" ON "quotes"("aiTaskApprovalId");
CREATE UNIQUE INDEX "contractor_ai_task_approvals_requestKey_key" ON "contractor_ai_task_approvals"("requestKey");
CREATE INDEX "contractor_ai_task_approvals_contractorId_status_createdAt_idx" ON "contractor_ai_task_approvals"("contractorId", "status", "createdAt");
CREATE INDEX "contractor_ai_task_approvals_conversationId_status_createdAt_idx" ON "contractor_ai_task_approvals"("conversationId", "status", "createdAt");

ALTER TABLE "contractor_ai_task_approvals" ADD CONSTRAINT "contractor_ai_task_approvals_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "contractor_ai_task_approvals" ADD CONSTRAINT "contractor_ai_task_approvals_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_aiTaskApprovalId_fkey" FOREIGN KEY ("aiTaskApprovalId") REFERENCES "contractor_ai_task_approvals"("taskId") ON DELETE SET NULL ON UPDATE CASCADE;
