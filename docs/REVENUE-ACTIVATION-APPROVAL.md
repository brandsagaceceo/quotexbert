# Revenue activation: consolidated approval review

**Decision status: nothing in this document is approved for production.**
Production migration history, recovery point, effective flags, Stripe behavior
and deployment remain unverified. These proposals do not establish prices,
activate billing or authorize spending. Existing subscriptions remain unchanged.

### Exact schema proposals — review only, not applied

The following are proposed SQL changes, not migrations installed in Prisma.
Review the exact Production history, dependencies, data, privileges and a
verified restore before separately approving any migration. No values are
seeded and no existing subscription is modified. Update the Prisma schema and
application with a separately reviewed migration only after approval.

**A. Trade/location pricing.** The current baseline creates both indexes shown
below. After verifying the composite index exists, remove only the redundant
single-trade index and remove `@unique` from `LeadPricing.trade` in Prisma:

```sql
DROP INDEX "public"."lead_pricing_trade_key";
```

Keep `"lead_pricing_trade_city_key"`. Rollback requires confirming that no trade
has multiple city rows before recreating the single-trade unique index; otherwise
rollback must stop for manual reconciliation. Verify price lookup, default-city
fallback, concurrent writes and existing rules in an isolated database.

**B. Versioned plan proposals.** Drafts are review records, not another
subscription system, and do not grant entitlements or publish prices.

```sql
CREATE TABLE "public"."contractor_plan_drafts" (
  "id" TEXT PRIMARY KEY,
  "planKey" TEXT NOT NULL,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "name" TEXT NOT NULL,
  "categoryIds" JSONB NOT NULL CHECK (jsonb_typeof("categoryIds") = 'array'),
  "leadCredits" INTEGER CHECK ("leadCredits" >= 0),
  "aiCredits" INTEGER CHECK ("aiCredits" >= 0),
  "proposedPriceCents" INTEGER CHECK ("proposedPriceCents" > 0),
  "currency" TEXT CHECK ("currency" ~ '^[A-Z]{3}$'),
  "status" TEXT NOT NULL DEFAULT 'draft'
    CHECK ("status" IN ('draft', 'review', 'approved', 'rejected')),
  "createdById" TEXT NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "reviewedById" TEXT REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  UNIQUE ("planKey", "revision")
);
```

Require audited review, immutable approved revisions, category validation,
explicit prices, subscriber transition policy and a separate controlled
publishing design before any draft can affect `ContractorSubscription`.

**C. Acquisition proposals and manual spend records.** These track proposals
and reported expenses only; they neither transfer funds nor automatically
assign revenue. No percentage or amount is supplied by this migration.

```sql
CREATE TABLE "public"."acquisition_budget_proposals" (
  "id" TEXT PRIMARY KEY,
  "periodStart" DATE NOT NULL,
  "periodEnd" DATE NOT NULL CHECK ("periodEnd" >= "periodStart"),
  "proposedBasisPoints" INTEGER CHECK ("proposedBasisPoints" BETWEEN 0 AND 10000),
  "proposedCapCents" BIGINT CHECK ("proposedCapCents" >= 0),
  "currency" TEXT CHECK ("currency" ~ '^[A-Z]{3}$'),
  "revenueBasis" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft'
    CHECK ("status" IN ('draft', 'review', 'approved', 'rejected')),
  "createdById" TEXT NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "reviewedById" TEXT REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3)
);
CREATE TABLE "public"."acquisition_spend_records" (
  "id" TEXT PRIMARY KEY,
  "budgetProposalId" TEXT NOT NULL
    REFERENCES "public"."acquisition_budget_proposals"("id") ON DELETE RESTRICT,
  "amountCents" BIGINT NOT NULL CHECK ("amountCents" > 0),
  "currency" TEXT NOT NULL CHECK ("currency" ~ '^[A-Z]{3}$'),
  "incurredOn" DATE NOT NULL,
  "source" TEXT NOT NULL,
  "externalReference" TEXT,
  "status" TEXT NOT NULL DEFAULT 'reported'
    CHECK ("status" IN ('reported', 'verified', 'void')),
  "recordedById" TEXT NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "verifiedById" TEXT REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "verifiedAt" TIMESTAMP(3)
);
CREATE INDEX "acquisition_spend_records_budget_date_idx"
  ON "public"."acquisition_spend_records"("budgetProposalId", "incurredOn");
```

Define approval, evidence, amendments, revenue basis and refund/dispute handling
before enabling persistence or interpreting a record as paid expenditure.

**D. Financial record provenance.** Extend the existing `transactions` table,
not the credit ledgers, with nullable verified-event fields. Historical rows
remain unknown until reconciled against authenticated Stripe records.

```sql
ALTER TABLE "public"."transactions"
  ADD COLUMN "amountCents" BIGINT,
  ADD COLUMN "currency" TEXT CHECK ("currency" ~ '^[A-Z]{3}$'),
  ADD COLUMN "stripeLivemode" BOOLEAN,
  ADD COLUMN "stripeCheckoutSessionId" TEXT;
CREATE UNIQUE INDEX "transactions_stripeCheckoutSessionId_key"
  ON "public"."transactions"("stripeCheckoutSessionId")
  WHERE "stripeCheckoutSessionId" IS NOT NULL;
```

Before using these fields, design and test a single idempotent verified paid
event per purchase in the existing transaction model. Reconcile existing invoice
duplicates before considering an invoice uniqueness constraint. Keep refunds,
disputes, fees and taxes explicit; split lead/AI allocations must not duplicate
the payment. Never infer historical currency, mode or net revenue from these
new nullable columns.

**E. Lead-pricing approval and audit history.** Pricing POST and DELETE are
currently hard-locked, even if an environment flag is set; GET remains
administrator-only. The following candidate records historical values without
linking to a mutable or deleted pricing row. It is not yet a Prisma migration:

```sql
CREATE TABLE "public"."lead_pricing_audit_events" (
  "id" TEXT PRIMARY KEY,
  "requestId" UUID NOT NULL UNIQUE,
  "actorId" TEXT NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "approvedById" TEXT NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "approvalReference" TEXT NOT NULL CHECK (length(btrim("approvalReference")) BETWEEN 1 AND 200),
  "reason" TEXT NOT NULL CHECK (length(btrim("reason")) BETWEEN 1 AND 1000),
  "action" TEXT NOT NULL CHECK ("action" IN ('create', 'update', 'delete')),
  "trade" TEXT NOT NULL CHECK (length(btrim("trade")) > 0),
  "city" TEXT NOT NULL CHECK (length(btrim("city")) > 0),
  "previousPriceCents" INTEGER,
  "newPriceCents" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    ("action" = 'create' AND "previousPriceCents" IS NULL AND "newPriceCents" IS NOT NULL AND "newPriceCents" > 0) OR
    ("action" = 'update' AND "previousPriceCents" IS NOT NULL AND "newPriceCents" IS NOT NULL AND "newPriceCents" > 0) OR
    ("action" = 'delete' AND "previousPriceCents" IS NOT NULL AND "newPriceCents" IS NULL)
  )
);
CREATE INDEX "lead_pricing_audit_events_trade_city_createdAt_idx"
  ON "public"."lead_pricing_audit_events"("trade", "city", "createdAt");
```

The explicit null checks are required because PostgreSQL CHECK accepts an
unknown result. The exact candidate SQL passed an isolated PostgreSQL test of
create/update/delete shapes, null and blank rejection and duplicate request IDs.
This does not test the future approval workflow, privilege restrictions,
atomic pricing writes or production compatibility. It remains unapproved;
no production audit table has been created.

The future implementation must verify administrator and approval authority
server-side, not trust a client-supplied approver or reference. Define a durable
approval workflow first, including whether actor and approver may be the same.
Require a reason and stable request ID; atomically record the actual before/after
values and mutation in one transaction, reject request-ID payload reuse, and
test concurrent updates, retries, authorization, failed audit writes and
rollback in the guarded PostgreSQL runner. An event must never be treated as
an approval merely because it names an approver. Only after owner approval,
schema/recovery review and successful tests may an explicitly default-off
write gate be implemented and enabled. The current lock has no enabling flag.

The SQL alone does not make events immutable: establish restricted database
roles, retention and tamper-evidence policy before enabling; a database owner
can otherwise alter history. Foreign keys restrict deletion of referenced users,
so review privacy/retention consequences and identity preservation before approval.
No historical actor or approval can be reconstructed for past price changes.

### Migration decision, preflight and rollback checklist — review only

The SQL proposals above are review candidates, **not approved migrations**.
No release should automatically execute them. Each needs a separately approved
Prisma migration and matching generated client/application changes, rehearsed
against an isolated restored copy and deployed only after approval of that exact
change. Review production migration history, drift, existing indexes, privileges,
locking time and application compatibility first; do not run unrelated pending
migrations. Take a consistent, encrypted, access-controlled backup and verify a
restore to a separate isolated database, including row counts and application
read checks. Record recovery point, backup owner, write-pause and maintenance
plan; rollback cannot be assumed to undo business activity.

Read-only preflight examples (run only against the intended database with
authorized access; inspect results rather than exporting customer details):

```sql
SELECT migration_name, finished_at, rolled_back_at
FROM "_prisma_migrations" ORDER BY started_at;
SELECT tablename, indexname, indexdef FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('lead_pricing', 'transactions', 'contractor_plan_drafts',
    'acquisition_budget_proposals', 'acquisition_spend_records',
    'lead_pricing_audit_events');
SELECT trade, count(*) FROM "public"."lead_pricing"
GROUP BY trade HAVING count(*) > 1;
SELECT "stripeInvoiceId", count(*) FROM "public"."transactions"
WHERE "stripeInvoiceId" IS NOT NULL
GROUP BY "stripeInvoiceId" HAVING count(*) > 1;
SELECT to_regclass('public.contractor_plan_drafts'),
       to_regclass('public.acquisition_budget_proposals'),
       to_regclass('public.acquisition_spend_records'),
       to_regclass('public.lead_pricing_audit_events');
```

- **A — `lead_pricing`:** Confirm both named unique indexes and composite
  `(trade, city)` uniqueness actually exist, and verify default-city lookup
  and all existing write paths. Dropping the trade index permits multiple
  cities and changes compatibility with any old code assuming one row per
  trade. To roll back, first pause pricing writes and run the duplicate-trade
  query above. If it returns any rows, stop and obtain an approved manual
  reconciliation; never delete rules automatically. Only when no duplicates
  exist: `CREATE UNIQUE INDEX "lead_pricing_trade_key" ON
  "public"."lead_pricing"("trade");`, restore the previous Prisma schema/client
  and verify lookups. Index creation can lock or fail if writes race.
- **B — `contractor_plan_drafts`, referencing `users`:** The SQL creates only
  proposal records; it does not enforce immutable approval or validation of
  actual category IDs, activate pricing, or migrate subscribers. Those require
  separately tested authorization, audit and publishing logic. Rollback after
  disabling dependent code and preserving/exporting any approved audit data:
  `DROP TABLE "public"."contractor_plan_drafts";`. Dropping it destroys drafts
  and review history; restore or retain records as required before approval.
- **C — `acquisition_budget_proposals` and `acquisition_spend_records`,
  referencing `users`:** No automatic spend or collected-revenue accounting is
  provided. Verification evidence, amended records and currency/revenue basis
  need application enforcement. After disabling dependent code and preserving
  records, rollback in dependency order: `DROP TABLE
  "public"."acquisition_spend_records";` then `DROP TABLE
  "public"."acquisition_budget_proposals";`. This destroys budget/spend audit
  history; restore/export first and verify retention requirements.
- **D — `transactions`:** The nullable columns preserve old rows but do not
  reconcile them. Check for conflicting proposed column/index names, old/new
  client compatibility, webhook retries, subscription versus purchase event
  ownership and possible multiple rows per checkout before enforcing uniqueness.
  The partial unique index applies only to the same non-null checkout session;
  it does not deduplicate invoices. After stopping new writes, exporting
  provenance and rolling back dependent application code, rollback is:

```sql
DROP INDEX "public"."transactions_stripeCheckoutSessionId_key";
ALTER TABLE "public"."transactions"
  DROP COLUMN "stripeCheckoutSessionId",
  DROP COLUMN "stripeLivemode",
  DROP COLUMN "currency",
  DROP COLUMN "amountCents";
```

  This destroys captured provenance; do not roll back without preserving and
  reconciling it. Reconcile historical invoice duplicates, taxes, refunds,
  disputes and test/live mode from authenticated evidence, never by inference.
- **E — `lead_pricing_audit_events`:** Confirm the table and index names are
  absent, users and privileges are compatible, and retention and restore are
  approved. Pause writes, preserve/export audit records and revert dependent
  application code to the hard lock before any rollback. Only with explicit
  approval after retention review: `DROP TABLE
  "public"."lead_pricing_audit_events";`. This destroys audit history and cannot
  undo changes already made. The restricted role design above is a prerequisite,
  not an optional follow-up.

Trial and promotion persistence have no approved schema or migration proposal
yet: settle eligibility, abuse prevention, terms and whether existing Stripe
objects suffice before designing one. The existing introductory-trial table is
not a promotion system. Existing subscriber rows and Stripe subscriptions must
not be silently rewritten when plan configuration is introduced.

### Existing migration candidates to inventory separately

The exact already-prepared SQL lives in the repository; these files are not a
claim that any migration is pending or applied in Production. Compare every
item with the real migration history and approve only the selected feature's
dependency chain after a tested restore:

- Dedicated lead and AI ledgers:
  [credit ledgers](../prisma/migrations/20261206180000_add_contractor_credit_ledgers/migration.sql),
  [ledger sources](../prisma/migrations/20261207100000_add_credit_ledger_sources/migration.sql).
- Separate universal allocations:
  [universal wallet](../prisma/migrations/20261207110000_add_universal_credit_wallet/migration.sql),
  [allocation split](../prisma/migrations/20261207120000_split_universal_credit_allocations/migration.sql)
  (the split deliberately aborts if the legacy wallet has activity or a balance).
- Refunds and trial:
  [refund reviews](../prisma/migrations/20261207130000_add_lead_credit_refund_reviews/migration.sql),
  [introductory trials](../prisma/migrations/20261207140000_add_contractor_introductory_trials/migration.sql),
  [universal lead refunds](../prisma/migrations/20261207150000_support_universal_lead_credit_refunds/migration.sql).
- Only if approved for monthly top-ups:
  [monthly top-ups](../prisma/migrations/20261207210000_add_contractor_monthly_credit_topups/migration.sql).
  Other AI/AutoPilot or appointment migrations are separate feature decisions;
  do not apply them merely because they appear later in migration order.

### Consolidated owner decisions before implementation or activation

1. Approve trade/category taxonomy, location fallback and exact subscription
   and lead prices, currency, taxes and separate lead/AI allowances; choose
   effective dates and changes for existing subscribers (including
   grandfathering, cancellation and upgrade/downgrade rules).
2. Set trial length, eligibility, verified business identity/uniqueness, existing
   trial reconciliation and abuse controls; decide promotion type, duration,
   audience, stacking, expiration and approval workflow.
3. Decide lead eligibility, invalid-lead evidence/deadlines, refund and credit
   expiry policies, permitted administrative adjustment sources, operator
   permissions, limits and audit retention.
4. Approve financial reconciliation scope and revenue basis (gross/net, taxes,
   refunds, disputes, fees, currency and mode), acquisition percentage/cap,
   attribution, spending evidence and who can approve any spending. No automatic
   spending is proposed.
5. Separately approve exact migrations and their tested backups/rollback,
   phased rollout, feature-gate changes, Stripe/tax readiness and production
   verification. Do not modify subscriptions or enable payment flows until
   those approvals and controls exist.
