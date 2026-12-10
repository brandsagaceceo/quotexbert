-- REVIEW PROPOSAL ONLY. Depends on the private project finances proposal.
-- Do not run against production without explicit approval, migration-history
-- review and a verified recovery point. Do not enable private project receipts
-- until storage orphan reconciliation and deletion retention are implemented.
ALTER TABLE "contractor_job_financial_entries"
  DROP CONSTRAINT "contractor_private_financial_entries_no_receipt_check";
