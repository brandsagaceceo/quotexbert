-- REVIEW PROPOSAL ONLY. Requires the contractor customer proposal.
-- Do not apply to production without explicit approval, migration-history
-- review and a verified recovery point.
CREATE TABLE "contractor_customer_notes" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "body" VARCHAR(2000) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contractor_customer_notes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contractor_customer_notes_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "contractor_customers"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "contractor_customer_notes_customerId_createdAt_idx"
  ON "contractor_customer_notes"("customerId", "createdAt");
