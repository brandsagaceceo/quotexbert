-- REVIEW PROPOSAL ONLY. Do not execute against production without explicit
-- approval, schema/migration-history review, and a verified recovery point.
CREATE TABLE "contractor_autopilot_material_rates" (
  "id" TEXT NOT NULL,
  "contractorId" TEXT NOT NULL,
  "label" VARCHAR(100) NOT NULL,
  "unit" VARCHAR(32) NOT NULL,
  "unitPriceCents" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contractor_autopilot_material_rates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contractor_autopilot_material_rates_unitPriceCents_check"
    CHECK ("unitPriceCents" >= 0 AND "unitPriceCents" <= 1000000000),
  CONSTRAINT "contractor_autopilot_material_rates_contractorId_fkey"
    FOREIGN KEY ("contractorId") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "contractor_autopilot_material_rates_contractorId_label_unit_key"
  ON "contractor_autopilot_material_rates"("contractorId", "label", "unit");
CREATE INDEX "contractor_autopilot_material_rates_contractorId_updatedAt_idx"
  ON "contractor_autopilot_material_rates"("contractorId", "updatedAt");
