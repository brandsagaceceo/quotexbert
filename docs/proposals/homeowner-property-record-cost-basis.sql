-- REVIEW PROPOSAL ONLY. Depends on homeowner-property-records.sql.
-- Do not apply to production without explicit approval, migration-history
-- review and a verified recovery point.
CREATE TABLE "homeowner_property_record_cost_bases" (
  "recordId" TEXT NOT NULL,
  "basis" VARCHAR(16) NOT NULL,
  "recordUpdatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "homeowner_property_record_cost_bases_pkey" PRIMARY KEY ("recordId"),
  CONSTRAINT "homeowner_property_record_cost_bases_recordId_fkey"
    FOREIGN KEY ("recordId") REFERENCES "homeowner_property_records"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "homeowner_property_record_cost_bases_basis_check"
    CHECK ("basis" IN ('actual', 'estimated'))
);
