-- REVIEW PROPOSAL ONLY: upgrade an existing quote-follow-up table created
-- from the older proposal. Do not execute without explicit approval,
-- migration-history review and a verified recovery point.
ALTER TABLE "contractor_quote_follow_ups" ADD COLUMN "remindedFor" TIMESTAMP(3);
