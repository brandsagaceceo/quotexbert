CREATE TABLE "lead_credit_refund_requests" (
    "id" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "leadCreditTransactionId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reason" TEXT NOT NULL,
    "evidence" TEXT NOT NULL,
    "reviewedByAdminId" TEXT,
    "reviewNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "lead_credit_refund_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lead_credit_refund_requests_status_check"
        CHECK ("status" IN ('pending', 'approved', 'rejected')),
    CONSTRAINT "lead_credit_refund_requests_reason_length_check"
        CHECK (char_length("reason") BETWEEN 3 AND 80),
    CONSTRAINT "lead_credit_refund_requests_evidence_length_check"
        CHECK (char_length("evidence") BETWEEN 20 AND 2000),
    CONSTRAINT "lead_credit_refund_requests_contractorId_fkey"
        FOREIGN KEY ("contractorId") REFERENCES "users"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "lead_credit_refund_requests_leadCreditTransactionId_fkey"
        FOREIGN KEY ("leadCreditTransactionId") REFERENCES "lead_credit_transactions"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "lead_credit_refund_requests_reviewedByAdminId_fkey"
        FOREIGN KEY ("reviewedByAdminId") REFERENCES "users"("id")
        ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "lead_credit_refund_requests_leadCreditTransactionId_key"
    ON "lead_credit_refund_requests"("leadCreditTransactionId");
CREATE INDEX "lead_credit_refund_requests_contractorId_createdAt_idx"
    ON "lead_credit_refund_requests"("contractorId", "createdAt");
CREATE INDEX "lead_credit_refund_requests_status_createdAt_idx"
    ON "lead_credit_refund_requests"("status", "createdAt");
