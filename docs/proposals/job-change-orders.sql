-- REVIEW PROPOSAL ONLY. Do not apply to production without explicit approval,
-- review of migration history and a verified recovery point.
CREATE TABLE "job_change_orders" (
  "id" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "homeownerId" TEXT NOT NULL,
  "contractorId" TEXT NOT NULL,
  "jobVersion" TIMESTAMP(3) NOT NULL,
  "requestedById" TEXT NOT NULL,
  "requestedByRole" VARCHAR(20) NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "scope" VARCHAR(3000) NOT NULL,
  "scheduleImpact" VARCHAR(1000) NOT NULL DEFAULT '',
  "amountDeltaCents" INTEGER,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "respondedById" TEXT,
  "respondedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "job_change_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "job_change_orders_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "leads"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "job_change_orders_role_check" CHECK ("requestedByRole" IN ('homeowner', 'contractor')),
  CONSTRAINT "job_change_orders_status_check" CHECK ("status" IN ('pending', 'approved', 'rejected', 'withdrawn'))
);
CREATE INDEX "job_change_orders_jobId_createdAt_idx" ON "job_change_orders"("jobId", "createdAt");
