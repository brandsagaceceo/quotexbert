ALTER TABLE "lead_credit_refund_requests"
    ALTER COLUMN "leadCreditTransactionId" DROP NOT NULL;

ALTER TABLE "lead_credit_refund_requests"
    ADD COLUMN "universalCreditTransactionId" TEXT;

CREATE UNIQUE INDEX "lead_credit_refund_requests_universalCreditTransactionId_key"
    ON "lead_credit_refund_requests"("universalCreditTransactionId");

ALTER TABLE "lead_credit_refund_requests"
    ADD CONSTRAINT "lead_credit_refund_requests_universalCreditTransactionId_fkey"
    FOREIGN KEY ("universalCreditTransactionId")
    REFERENCES "universal_credit_transactions"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "lead_credit_refund_requests"
    ADD CONSTRAINT "lead_credit_refund_requests_exactly_one_transaction_check"
    CHECK (
        ("leadCreditTransactionId" IS NOT NULL AND "universalCreditTransactionId" IS NULL)
        OR
        ("leadCreditTransactionId" IS NULL AND "universalCreditTransactionId" IS NOT NULL)
    );
