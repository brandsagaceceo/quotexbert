-- REVIEW PROPOSAL ONLY. Depends on homeowner-properties.sql. Never apply to
-- production without explicit approval, migration-history review and backup.
CREATE TABLE "homeowner_property_records" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "kind" VARCHAR(24) NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "occurredOn" VARCHAR(10),
  "contractorName" VARCHAR(120) NOT NULL DEFAULT '',
  "costCents" INTEGER,
  "notes" VARCHAR(2000) NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "homeowner_property_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "homeowner_property_records_propertyId_fkey" FOREIGN KEY ("propertyId")
    REFERENCES "homeowner_properties"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "homeowner_property_records_kind_check"
    CHECK ("kind" IN ('renovation', 'maintenance', 'future_plan')),
  CONSTRAINT "homeowner_property_records_cost_check"
    CHECK ("costCents" IS NULL OR "costCents" >= 0)
);
CREATE INDEX "homeowner_property_records_propertyId_occurredOn_idx"
  ON "homeowner_property_records"("propertyId", "occurredOn");
