-- REVIEW PROPOSAL ONLY. Depends on saved-project-milestones.sql.
-- Do not apply to production without explicit approval, migration-history
-- review and a verified recovery point.
CREATE TABLE "saved_project_milestone_shares" (
  "milestoneId" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "jobVersion" TIMESTAMP(3) NOT NULL,
  "contractorId" TEXT NOT NULL,
  "homeownerConfirmedVersion" TIMESTAMP(3),
  "homeownerConfirmedAt" TIMESTAMP(3),
  "contractorConfirmedVersion" TIMESTAMP(3),
  "contractorConfirmedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "saved_project_milestone_shares_pkey" PRIMARY KEY ("milestoneId"),
  CONSTRAINT "saved_project_milestone_shares_milestoneId_fkey"
    FOREIGN KEY ("milestoneId") REFERENCES "saved_project_milestones"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "saved_project_milestone_shares_jobId_contractorId_idx"
  ON "saved_project_milestone_shares"("jobId", "contractorId");
