-- REVIEW PROPOSAL ONLY: no production execution without separate approval,
-- verified recovery, target-schema comparison, and isolated rehearsal.
-- Existing manual quote and homeowner project reads only. These nullable
-- columns remain unusable for the gated AI/private-project workflows.
-- Apply atomically. Reconcile this change with future migrations before
-- enabling those workflows; their existing proposals also add these columns.

ALTER TABLE "quotes"
  ADD COLUMN "aiTaskApprovalId" TEXT,
  ADD CONSTRAINT "quotes_launch_ai_approval_disabled_check"
    CHECK ("aiTaskApprovalId" IS NULL);

ALTER TABLE "saved_projects"
  ADD COLUMN "privateCustomerId" TEXT,
  ADD COLUMN "contractorQuotedValueCents" INTEGER,
  ADD CONSTRAINT "saved_projects_launch_private_fields_disabled_check"
    CHECK ("privateCustomerId" IS NULL AND "contractorQuotedValueCents" IS NULL);
