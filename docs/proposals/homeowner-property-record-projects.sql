-- REVIEW PROPOSAL ONLY. Depends on homeowner-property-records.sql.
-- Do not apply to production without explicit approval, migration-history
-- review and a verified recovery point.
CREATE TABLE "homeowner_property_record_projects" (
  "recordId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  CONSTRAINT "homeowner_property_record_projects_pkey" PRIMARY KEY ("recordId"),
  CONSTRAINT "homeowner_property_record_projects_recordId_fkey"
    FOREIGN KEY ("recordId") REFERENCES "homeowner_property_records"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "homeowner_property_record_projects_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "saved_projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "homeowner_property_record_projects_projectId_idx"
  ON "homeowner_property_record_projects"("projectId");
