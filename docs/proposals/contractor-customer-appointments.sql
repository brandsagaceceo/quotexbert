-- REVIEW PROPOSAL ONLY. Requires the reviewed contractor_customers proposal.
-- Do not execute against production without explicit approval, migration
-- history/schema review, and a verified recovery point.
CREATE TABLE "contractor_customer_appointments" (
  "id" TEXT NOT NULL,
  "contractorId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "officeType" VARCHAR(24) NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "timeZone" TEXT NOT NULL DEFAULT 'America/Toronto',
  "durationMinutes" INTEGER NOT NULL DEFAULT 60,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "confirmationRevision" INTEGER NOT NULL DEFAULT 0,
  "note" VARCHAR(1000),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contractor_customer_appointments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contractor_customer_appointments_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contractor_customer_appointments_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "contractor_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "contractor_customer_appointments_contractorId_startsAt_idx" ON "contractor_customer_appointments"("contractorId", "startsAt");
CREATE INDEX "contractor_customer_appointments_customerId_startsAt_idx" ON "contractor_customer_appointments"("customerId", "startsAt");
