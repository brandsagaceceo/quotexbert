-- REVIEW PROPOSAL ONLY. Depends on saved-project-milestones.sql.
-- Do not apply to production without explicit approval, migration-history
-- review and a verified recovery point.
CREATE TABLE "contractor_private_milestone_confirmations" (
  "milestoneId" TEXT NOT NULL,
  "contractorId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "milestoneVersion" TIMESTAMP(3) NOT NULL,
  "projectVersion" TIMESTAMP(3) NOT NULL,
  "customerVersion" TIMESTAMP(3) NOT NULL,
  "linkEpoch" TEXT NOT NULL,
  "tokenHash" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "confirmedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contractor_private_milestone_confirmations_pkey" PRIMARY KEY ("milestoneId"),
  CONSTRAINT "contractor_private_milestone_confirmations_milestoneId_fkey"
    FOREIGN KEY ("milestoneId") REFERENCES "saved_project_milestones"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "contractor_private_milestone_confirmations_tokenHash_key"
  ON "contractor_private_milestone_confirmations"("tokenHash");
