-- REVIEW PROPOSAL ONLY. Requires job_change_orders from job-change-orders.sql.
-- Do not apply to production without explicit approval, migration-history review,
-- and a verified recovery point.
ALTER TABLE "job_change_orders"
  ALTER COLUMN "jobId" DROP NOT NULL,
  ALTER COLUMN "homeownerId" DROP NOT NULL,
  ALTER COLUMN "jobVersion" DROP NOT NULL;

ALTER TABLE "job_change_orders"
  ADD COLUMN "privateProjectId" TEXT,
  ADD COLUMN "customerId" TEXT,
  ADD COLUMN "projectVersion" TIMESTAMP(3),
  ADD COLUMN "customerVersion" TIMESTAMP(3),
  ADD COLUMN "materialsDeltaCents" INTEGER,
  ADD COLUMN "labourDeltaCents" INTEGER,
  ADD COLUMN "timelineDeltaDays" INTEGER,
  ADD COLUMN "customerReviewTokenHash" VARCHAR(64),
  ADD COLUMN "customerReviewExpiresAt" TIMESTAMP(3),
  ADD COLUMN "customerReviewEpoch" VARCHAR(36);

ALTER TABLE "job_change_orders"
  ADD CONSTRAINT "job_change_orders_privateProjectId_fkey"
    FOREIGN KEY ("privateProjectId") REFERENCES "saved_projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "job_change_orders_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "contractor_customers"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "job_change_orders_context_check" CHECK (
    ("jobId" IS NOT NULL AND "privateProjectId" IS NULL AND "homeownerId" IS NOT NULL
      AND "jobVersion" IS NOT NULL AND "projectVersion" IS NULL
      AND "customerId" IS NULL AND "customerVersion" IS NULL)
    OR
    ("jobId" IS NULL AND "privateProjectId" IS NOT NULL AND "homeownerId" IS NULL
      AND "jobVersion" IS NULL AND "projectVersion" IS NOT NULL
      AND "customerId" IS NOT NULL AND "customerVersion" IS NOT NULL)
  ),
  ADD CONSTRAINT "job_change_orders_private_review_token_check" CHECK (
    ("customerReviewTokenHash" IS NULL AND "customerReviewExpiresAt" IS NULL AND "customerReviewEpoch" IS NULL)
    OR
    ("privateProjectId" IS NOT NULL AND "customerReviewTokenHash" IS NOT NULL
      AND "customerReviewExpiresAt" IS NOT NULL AND "customerReviewEpoch" IS NOT NULL)
  ),
  ADD CONSTRAINT "job_change_orders_cost_delta_check" CHECK (
    ("materialsDeltaCents" IS NULL OR "materialsDeltaCents" >= 0)
    AND ("labourDeltaCents" IS NULL OR "labourDeltaCents" >= 0)
    AND ("timelineDeltaDays" IS NULL OR "timelineDeltaDays" BETWEEN -3650 AND 3650)
  );

CREATE UNIQUE INDEX "job_change_orders_customerReviewTokenHash_key"
  ON "job_change_orders"("customerReviewTokenHash");
CREATE INDEX "job_change_orders_privateProjectId_createdAt_idx"
  ON "job_change_orders"("privateProjectId", "createdAt");
