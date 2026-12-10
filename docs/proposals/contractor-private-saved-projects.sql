-- REVIEW PROPOSAL ONLY. Never apply to production without explicit approval,
-- review of the exact schema and migration history, and a verified recovery point.
-- Depends on the approved contractor_customers schema.
ALTER TABLE "saved_projects" ALTER COLUMN "homeownerId" DROP NOT NULL;
ALTER TABLE "saved_projects" ADD COLUMN "privateCustomerId" TEXT;
ALTER TABLE "saved_projects" ADD CONSTRAINT "saved_projects_privateCustomerId_fkey"
  FOREIGN KEY ("privateCustomerId") REFERENCES "contractor_customers"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "saved_projects" ADD CONSTRAINT "saved_projects_one_owner_check"
  CHECK (("homeownerId" IS NOT NULL AND "privateCustomerId" IS NULL) OR
         ("homeownerId" IS NULL AND "privateCustomerId" IS NOT NULL));
ALTER TABLE "saved_projects" ADD CONSTRAINT "saved_projects_private_not_published_check"
  CHECK ("privateCustomerId" IS NULL OR
         ("postedAsLeadId" IS NULL AND "aiEstimateId" IS NULL AND "status" IN ('draft', 'archived')));
CREATE INDEX "saved_projects_privateCustomerId_idx" ON "saved_projects"("privateCustomerId");
