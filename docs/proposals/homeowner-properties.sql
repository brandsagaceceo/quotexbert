-- REVIEW PROPOSAL ONLY. Never apply to production without explicit approval,
-- review of migration history and a verified recovery point.
CREATE TABLE "homeowner_properties" (
  "id" TEXT NOT NULL,
  "homeownerId" TEXT NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "address" VARCHAR(300) NOT NULL DEFAULT '',
  "notes" VARCHAR(2000) NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "homeowner_properties_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "homeowner_properties_homeownerId_fkey" FOREIGN KEY ("homeownerId")
    REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "homeowner_properties_homeownerId_createdAt_idx"
  ON "homeowner_properties"("homeownerId", "createdAt");
CREATE TABLE "saved_project_properties" (
  "projectId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  CONSTRAINT "saved_project_properties_pkey" PRIMARY KEY ("projectId"),
  CONSTRAINT "saved_project_properties_projectId_fkey" FOREIGN KEY ("projectId")
    REFERENCES "saved_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "saved_project_properties_propertyId_fkey" FOREIGN KEY ("propertyId")
    REFERENCES "homeowner_properties"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "saved_project_properties_propertyId_idx" ON "saved_project_properties"("propertyId");
