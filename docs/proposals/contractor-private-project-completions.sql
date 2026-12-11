-- REVIEW PROPOSAL ONLY. Requires saved_projects and contractor_customers.
-- Do not apply to production without explicit approval, migration-history review,
-- and a verified recovery point.
CREATE TABLE "contractor_private_project_completions" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "contractorId" TEXT NOT NULL,
  "projectLockId" TEXT,
  "status" VARCHAR(24) NOT NULL DEFAULT 'pending',
  "projectVersion" TIMESTAMP(3) NOT NULL,
  "customerVersion" TIMESTAMP(3) NOT NULL,
  "completionDate" DATE NOT NULL,
  "contractorNotes" VARCHAR(2000) NOT NULL DEFAULT '',
  "customerNotes" VARCHAR(2000),
  "tokenHash" VARCHAR(64),
  "linkEpoch" VARCHAR(36),
  "expiresAt" TIMESTAMP(3),
  "respondedAt" TIMESTAMP(3),
  "confirmedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contractor_private_project_completions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contractor_private_project_completions_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "saved_projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contractor_private_project_completions_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "contractor_customers"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contractor_private_project_completions_status_check"
    CHECK ("status" IN ('pending', 'confirmed', 'changes_requested', 'withdrawn')),
  CONSTRAINT "contractor_private_project_completions_lock_check"
    CHECK (("status" IN ('pending', 'confirmed') AND "projectLockId" = "projectId")
      OR ("status" IN ('changes_requested', 'withdrawn') AND "projectLockId" IS NULL)),
  CONSTRAINT "contractor_private_project_completions_link_check"
    CHECK (("tokenHash" IS NULL AND "linkEpoch" IS NULL AND "expiresAt" IS NULL)
      OR ("status" = 'pending' AND "tokenHash" IS NOT NULL AND "linkEpoch" IS NOT NULL AND "expiresAt" IS NOT NULL)),
  CONSTRAINT "contractor_private_project_completions_response_check"
    CHECK (("status" = 'pending' AND "respondedAt" IS NULL)
      OR ("status" <> 'pending' AND "respondedAt" IS NOT NULL)),
  CONSTRAINT "contractor_private_project_completions_confirmed_check"
    CHECK (("status" = 'confirmed' AND "confirmedAt" IS NOT NULL)
      OR ("status" <> 'confirmed' AND "confirmedAt" IS NULL)),
  CONSTRAINT "contractor_private_project_completions_deficiency_check"
    CHECK ("status" <> 'changes_requested'
      OR ("customerNotes" IS NOT NULL AND length(btrim("customerNotes")) > 0))
);

CREATE UNIQUE INDEX "contractor_private_project_completions_projectLockId_key"
  ON "contractor_private_project_completions"("projectLockId");
CREATE UNIQUE INDEX "contractor_private_project_completions_tokenHash_key"
  ON "contractor_private_project_completions"("tokenHash");
CREATE INDEX "contractor_private_project_completions_projectId_createdAt_idx"
  ON "contractor_private_project_completions"("projectId", "createdAt");
CREATE INDEX "contractor_private_project_completions_customerId_createdAt_idx"
  ON "contractor_private_project_completions"("customerId", "createdAt");
