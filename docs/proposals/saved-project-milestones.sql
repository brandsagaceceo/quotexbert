-- REVIEW PROPOSAL ONLY. Never apply to production without explicit approval,
-- review of migration history and a verified recovery point.
CREATE TABLE "saved_project_milestones" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "notes" VARCHAR(2000) NOT NULL DEFAULT '',
  "plannedDate" VARCHAR(10),
  "status" VARCHAR(20) NOT NULL DEFAULT 'planned',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "saved_project_milestones_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "saved_project_milestones_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "saved_projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "saved_project_milestones_status_check"
    CHECK ("status" IN ('planned', 'in_progress', 'completed'))
);
CREATE INDEX "saved_project_milestones_projectId_plannedDate_idx"
  ON "saved_project_milestones"("projectId", "plannedDate");
