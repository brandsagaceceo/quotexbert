-- REVIEW PROPOSAL ONLY. Do not execute against production without explicit
-- approval, schema/migration-history review, and a verified recovery point.
CREATE TABLE "contractor_autopilot_service_areas" (
  "contractorId" TEXT NOT NULL,
  "cities" JSONB NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contractor_autopilot_service_areas_pkey" PRIMARY KEY ("contractorId"),
  CONSTRAINT "contractor_autopilot_service_areas_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
