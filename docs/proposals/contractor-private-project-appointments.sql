-- REVIEW PROPOSAL ONLY. Depends on the contractor customer, appointment and
-- private saved-project proposals. Never execute against production without
-- explicit approval, migration-history review and a verified recovery point.
ALTER TABLE "contractor_customer_appointments" ADD COLUMN "privateProjectId" TEXT;
ALTER TABLE "contractor_customer_appointments" ADD CONSTRAINT "contractor_customer_appointments_privateProjectId_fkey"
  FOREIGN KEY ("privateProjectId") REFERENCES "saved_projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "contractor_customer_appointments_privateProjectId_idx"
  ON "contractor_customer_appointments"("privateProjectId");
