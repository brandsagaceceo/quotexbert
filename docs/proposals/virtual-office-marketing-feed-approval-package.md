# Virtual Office, Marketing Centre and advanced Feed approval package

**Review only. No production SQL has been applied by this release.** This package is
for schema review and approval, not a blind replay. Production schema state must be
checked by the Neon operator immediately before execution. Skip any object already
present and verified; do not rerun `CREATE` or `ALTER` statements against existing
objects.

## What is implemented and what remains gated

| Area                      | Existing manual capability                                                                                                                                                                                                              | Database / operational dependency                                                                                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contractor Virtual Office | The contractor dashboard, accepted jobs, quote workspace, private CRM, appointments and per-job finance pages/APIs exist. Manual customer records, appointment changes, expense/revenue entries and per-job totals do not call paid AI. | CRM, private-customer appointment and finance tables below, plus their `*_DATABASE_READY` and feature flags. Receipt photos also need the existing private object-storage configuration. |
| Profitability             | Per-job planned-profit estimates and manually recorded balances are implemented. They are not a consolidated P&L, tax report, or complete accounting calculation. A planning quote is not received revenue.                             | Finance-entry and quote-link tables below.                                                                                                                                               |
| Receipt suggestions       | Manual entry and optional browser text recognition do not require AI credits. Paid AI receipt extraction remains gated and is excluded from this package.                                                                               | Private receipt storage registry for uploads; keep receipt-AI flags and AI-result table disabled.                                                                                        |
| Marketing Centre          | Inquiry review and campaign/placement code exists on the development release branch.                                                                                                                                                    | Inquiry and campaign tables below. Ads remain disabled unless separately approved; campaign rows default to draft/disabled.                                                              |
| Advanced Feed             | Gallery/collection code exists on the development release branch.                                                                                                                                                                       | Gallery/collection tables and image registry below. Registry migration inventories existing image paths; gallery uploads additionally require verified image reconciliation.             |

The contractor dashboard access change is part of the compatible code release. It
does not bypass any API/database gates. Private, authenticated workflows still need
an authorized test account for live record-level acceptance testing.

## Preflight and recovery requirements

1. Verify the exact Neon Production project/branch and create a recoverable snapshot.
   Record the snapshot identifier and establish that it is restorable before any
   write. Do not restore or migrate Production as part of this package.
2. Read Prisma migration history and inspect exact tables, columns, indexes,
   constraints, and foreign keys. These contractor proposals are not recorded as
   Prisma migration files; use object inspection as well as `_prisma_migrations`.
3. Check each bundle's dependencies below. Apply only missing, reviewed objects, in
   order, using a transaction per bundle where possible. If a statement fails,
   stop and roll back that uncommitted transaction; do not skip ahead.
4. Verify the resulting schema and run the focused application tests before setting
   any production `*_DATABASE_READY` flag.
5. After writes begin, do not roll back by dropping tables or constraints: preserve
   new records and use a forward fix. A production restore is a separate, explicitly
   approved recovery action.

Read-only inventory example:

```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'job_appointments',
    'contractor_customers',
    'contractor_customer_appointments',
    'contractor_customer_notes',
    'contractor_job_financial_entries',
    'contractor_job_finance_quotes',
    'contractor_receipt_objects',
    'saved_projects',
    'marketing_inquiries',
    'marketing_inquiry_images',
    'marketing_inquiry_activities',
    'marketing_ad_settings',
    'marketing_campaigns',
    'marketing_ad_event_receipts',
    'inspiration_posts',
    'inspiration_post_saves',
    'inspiration_post_images',
    'inspiration_collections',
    'inspiration_collection_items',
    'inspiration_image_objects'
  )
ORDER BY table_name;

SELECT migration_name, finished_at, rolled_back_at
FROM "_prisma_migrations"
WHERE migration_name IN (
  '20261206190000_add_job_appointments',
  '20261214150000_add_marketing_inquiries',
  '20261214160000_add_marketing_campaigns',
  '20261214170000_add_inspiration_galleries_collections',
  '20261214180000_add_inspiration_image_registry'
)
ORDER BY migration_name;
```

The `20261206190000_add_job_appointments` migration is already in `live`'s Prisma
history; apply it only if the Production migration ledger confirms it is absent.
The four 20261214 Marketing/Feed migrations are on the development release branch
and are not part of the current production release.

## Bundle A — Virtual Office database

Dependencies: existing `users`, `leads`, `quotes`, and `saved_projects` tables.
The accepted-job appointment table is a Prisma migration; the CRM, private
appointment, and finance objects are existing review proposals.

### A1. Assigned-job appointment table — only if the migration ledger says absent

Source: `prisma/migrations/20261206190000_add_job_appointments/migration.sql`.

```sql
CREATE TABLE "job_appointments" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "homeownerId" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "timeZone" TEXT NOT NULL DEFAULT 'America/Toronto',
    "durationMinutes" INTEGER NOT NULL DEFAULT 60,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "note" VARCHAR(1000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "job_appointments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "job_appointments_durationMinutes_check" CHECK ("durationMinutes" IN (30, 60, 90, 120, 180, 240)),
    CONSTRAINT "job_appointments_status_check" CHECK ("status" IN ('requested', 'confirmed', 'declined', 'cancelled'))
);

CREATE INDEX "job_appointments_jobId_status_startsAt_idx"
    ON "job_appointments"("jobId", "status", "startsAt");
CREATE INDEX "job_appointments_homeownerId_startsAt_idx"
    ON "job_appointments"("homeownerId", "startsAt");
CREATE INDEX "job_appointments_contractorId_startsAt_idx"
    ON "job_appointments"("contractorId", "startsAt");

ALTER TABLE "job_appointments"
    ADD CONSTRAINT "job_appointments_jobId_fkey"
    FOREIGN KEY ("jobId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_appointments"
    ADD CONSTRAINT "job_appointments_homeownerId_fkey"
    FOREIGN KEY ("homeownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_appointments"
    ADD CONSTRAINT "job_appointments_contractorId_fkey"
    FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_appointments"
    ADD CONSTRAINT "job_appointments_requestedById_fkey"
    FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

### A2. Private CRM customers

Source: `docs/proposals/contractor-customers.sql`. This includes the currently
used follow-up and consent-version columns.

```sql
CREATE TABLE "contractor_customers" (
  "id" TEXT NOT NULL,
  "contractorId" TEXT NOT NULL,
  "homeownerId" TEXT,
  "name" VARCHAR(120) NOT NULL,
  "email" VARCHAR(254),
  "phone" VARCHAR(40),
  "source" VARCHAR(24) NOT NULL,
  "status" VARCHAR(24) NOT NULL DEFAULT 'new',
  "notes" TEXT NOT NULL DEFAULT '',
  "nextFollowUpAt" TIMESTAMP(3),
  "followUpRemindedFor" TIMESTAMP(3),
  "inquiryConsentAt" TIMESTAMP(3),
  "inquiryConsentVersion" VARCHAR(64),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contractor_customers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contractor_customers_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contractor_customers_homeownerId_fkey" FOREIGN KEY ("homeownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "contractor_customers_contractorId_homeownerId_key" ON "contractor_customers"("contractorId", "homeownerId");
CREATE INDEX "contractor_customers_contractorId_updatedAt_idx" ON "contractor_customers"("contractorId", "updatedAt");
CREATE INDEX "contractor_customers_contractorId_nextFollowUpAt_idx" ON "contractor_customers"("contractorId", "nextFollowUpAt");
```

### A3. Private customer appointments

Requires A2. Source: `docs/proposals/contractor-customer-appointments.sql`.

```sql
CREATE TABLE "contractor_customer_appointments" (
  "id" TEXT NOT NULL,
  "contractorId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "officeType" VARCHAR(24) NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "timeZone" TEXT NOT NULL DEFAULT 'America/Toronto',
  "durationMinutes" INTEGER NOT NULL DEFAULT 60,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "confirmationRevision" INTEGER NOT NULL DEFAULT 0,
  "note" VARCHAR(1000),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contractor_customer_appointments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contractor_customer_appointments_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contractor_customer_appointments_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "contractor_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "contractor_customer_appointments_contractorId_startsAt_idx" ON "contractor_customer_appointments"("contractorId", "startsAt");
CREATE INDEX "contractor_customer_appointments_customerId_startsAt_idx" ON "contractor_customer_appointments"("customerId", "startsAt");
```

### A4. Per-job financial entries and quote selection

Requires existing `users`, `leads`, and `quotes`. Sources:
`docs/proposals/contractor-job-financial-entries.sql` and
`docs/proposals/contractor-job-finance-quotes.sql`.

```sql
CREATE TABLE "contractor_job_financial_entries" (
  "id" TEXT NOT NULL,
  "contractorId" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "basis" VARCHAR(16) NOT NULL DEFAULT 'actual',
  "category" VARCHAR(24) NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "description" VARCHAR(250) NOT NULL,
  "occurredOn" DATE NOT NULL,
  "merchant" VARCHAR(200),
  "subtotalCents" INTEGER,
  "taxCents" INTEGER,
  "receiptPath" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contractor_job_financial_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contractor_job_financial_entries_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contractor_job_financial_entries_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "contractor_job_financial_entries_contractorId_jobId_occurre_idx" ON "contractor_job_financial_entries"("contractorId", "jobId", "occurredOn");

CREATE TABLE "contractor_job_finance_quotes" (
  "contractorId" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "contractor_job_finance_quotes_pkey" PRIMARY KEY ("contractorId", "jobId"),
  CONSTRAINT "contractor_job_finance_quotes_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contractor_job_finance_quotes_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contractor_job_finance_quotes_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "contractor_job_finance_quotes_quoteId_idx" ON "contractor_job_finance_quotes"("quoteId");
```

### A5. Receipt object registry

Requires A4. Source: `docs/proposals/contractor-receipt-object-registry.sql`.
This is needed for receipt photo readiness/reconciliation; verify the existing
private object-storage configuration before enabling uploads.

```sql
CREATE TABLE "contractor_receipt_objects" (
  "pathname" TEXT NOT NULL,
  "contractorId" TEXT NOT NULL,
  "entryId" TEXT NOT NULL,
  "state" VARCHAR(16) NOT NULL DEFAULT 'pending',
  "nextCheckAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contractor_receipt_objects_pkey" PRIMARY KEY ("pathname"),
  CONSTRAINT "contractor_receipt_objects_state_check" CHECK ("state" IN ('pending', 'attached', 'deleting'))
);
CREATE INDEX "contractor_receipt_objects_nextCheckAt_idx" ON "contractor_receipt_objects"("nextCheckAt");
CREATE INDEX "contractor_job_financial_entries_receiptPath_idx" ON "contractor_job_financial_entries"("receiptPath");
```

### A6. Optional notes history and private customer projects

Notes history requires A2. Private projects require A2 and existing `saved_projects`;
private project finances additionally require A4. These are separate, optional CRM
capabilities and can be activated after the core Virtual Office bundle.

```sql
CREATE TABLE "contractor_customer_notes" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "body" VARCHAR(2000) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contractor_customer_notes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contractor_customer_notes_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "contractor_customers"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "contractor_customer_notes_customerId_createdAt_idx"
  ON "contractor_customer_notes"("customerId", "createdAt");

ALTER TABLE "saved_projects" ALTER COLUMN "homeownerId" DROP NOT NULL;
ALTER TABLE "saved_projects" ADD COLUMN "privateCustomerId" TEXT;
ALTER TABLE "saved_projects" ADD CONSTRAINT "saved_projects_privateCustomerId_fkey"
  FOREIGN KEY ("privateCustomerId") REFERENCES "contractor_customers"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "saved_projects" ADD CONSTRAINT "saved_projects_one_owner_check"
  CHECK (("homeownerId" IS NOT NULL AND "privateCustomerId" IS NULL) OR
         ("homeownerId" IS NULL AND "privateCustomerId" IS NOT NULL));
ALTER TABLE "saved_projects" ADD CONSTRAINT "saved_projects_private_not_published_check"
  CHECK ("privateCustomerId" IS NULL OR
         ("postedAsLeadId" IS NULL AND "aiEstimateId" IS NULL AND "status" IN ('draft', 'archived')));
CREATE INDEX "saved_projects_privateCustomerId_idx" ON "saved_projects"("privateCustomerId");

ALTER TABLE "saved_projects" ADD COLUMN "contractorQuotedValueCents" INTEGER;
ALTER TABLE "saved_projects" ADD CONSTRAINT "saved_projects_private_quote_value_check"
  CHECK ("contractorQuotedValueCents" IS NULL OR
         ("privateCustomerId" IS NOT NULL AND "contractorQuotedValueCents" BETWEEN 0 AND 1000000000));
ALTER TABLE "contractor_job_financial_entries" ALTER COLUMN "jobId" DROP NOT NULL;
ALTER TABLE "contractor_job_financial_entries" ADD COLUMN "savedProjectId" TEXT;
ALTER TABLE "contractor_job_financial_entries" ADD CONSTRAINT "contractor_job_financial_entries_savedProjectId_fkey"
  FOREIGN KEY ("savedProjectId") REFERENCES "saved_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "contractor_job_financial_entries" ADD CONSTRAINT "contractor_financial_entries_one_project_check"
  CHECK (("jobId" IS NOT NULL AND "savedProjectId" IS NULL) OR
         ("jobId" IS NULL AND "savedProjectId" IS NOT NULL));
ALTER TABLE "contractor_job_financial_entries" ADD CONSTRAINT "contractor_private_financial_entries_no_receipt_check"
  CHECK ("savedProjectId" IS NULL OR "receiptPath" IS NULL);
CREATE INDEX "contractor_job_financial_entries_contractorId_savedProjectI_idx"
  ON "contractor_job_financial_entries"("contractorId", "savedProjectId", "occurredOn");
```

Private-project appointment association, if explicitly wanted, is a further
dependent migration after A3 and the private-project part of A6:

```sql
ALTER TABLE "contractor_customer_appointments" ADD COLUMN "privateProjectId" TEXT;
ALTER TABLE "contractor_customer_appointments" ADD CONSTRAINT "contractor_customer_appointments_privateProjectId_fkey"
  FOREIGN KEY ("privateProjectId") REFERENCES "saved_projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "contractor_customer_appointments_privateProjectId_idx"
  ON "contractor_customer_appointments"("privateProjectId");
```

Do **not** apply `contractor-private-project-receipts.sql` in this batch: it removes
a guard against private-project receipt paths, and its own proposal requires storage
orphan reconciliation/deletion retention that is not yet verified. Keep private
project receipt uploads and all paid receipt-AI extraction disabled.

## Bundle B — Marketing Centre

Dependencies: existing `users`, `seo_articles`, and `affiliate_products`; apply the
inquiry bundle before campaigns. These statements are copied from development
migrations `20261214150000_add_marketing_inquiries` and
`20261214160000_add_marketing_campaigns`.

### B1. Advertiser inquiries and image review records

```sql
CREATE TABLE "marketing_inquiries" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "requestKey" TEXT NOT NULL,
  "companyName" TEXT NOT NULL,
  "contactName" TEXT NOT NULL,
  "contactEmail" TEXT NOT NULL,
  "businessCategory" TEXT NOT NULL,
  "serviceArea" TEXT NOT NULL,
  "audience" TEXT NOT NULL,
  "placements" TEXT NOT NULL,
  "budget" TEXT NOT NULL,
  "details" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'submitted',
  "followUpAt" TIMESTAMP(3),
  "proposedPackage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "marketing_inquiries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketing_inquiries_category_check" CHECK ("businessCategory" IN ('manufacturer', 'supplier', 'retailer', 'equipment_rental', 'workwear', 'other_non_competing')),
  CONSTRAINT "marketing_inquiries_audience_check" CHECK ("audience" IN ('contractors', 'homeowners', 'both')),
  CONSTRAINT "marketing_inquiries_status_check" CHECK ("status" IN ('submitted', 'reviewing', 'contacted', 'declined', 'closed')),
  CONSTRAINT "marketing_inquiries_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "marketing_inquiries_requestKey_key" ON "marketing_inquiries"("requestKey");
CREATE INDEX "marketing_inquiries_ownerId_createdAt_idx" ON "marketing_inquiries"("ownerId", "createdAt");
CREATE INDEX "marketing_inquiries_status_followUpAt_idx" ON "marketing_inquiries"("status", "followUpAt");

CREATE TABLE "marketing_inquiry_images" (
  "id" TEXT NOT NULL,
  "inquiryId" TEXT NOT NULL,
  "imagePath" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "permissionConfirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewStatus" TEXT NOT NULL DEFAULT 'pending',
  "reviewedAt" TIMESTAMP(3),
  "reviewedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "marketing_inquiry_images_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketing_inquiry_images_review_status_check" CHECK ("reviewStatus" IN ('pending', 'approved', 'rejected')),
  CONSTRAINT "marketing_inquiry_images_kind_check" CHECK ("kind" IN ('logo', 'creative')),
  CONSTRAINT "marketing_inquiry_images_review_audit_check" CHECK (
    ("reviewStatus" = 'pending' AND "reviewedAt" IS NULL AND "reviewedBy" IS NULL) OR
    ("reviewStatus" IN ('approved', 'rejected') AND "reviewedAt" IS NOT NULL AND "reviewedBy" IS NOT NULL)
  ),
  CONSTRAINT "marketing_inquiry_images_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "marketing_inquiries"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "marketing_inquiry_images_imagePath_key" ON "marketing_inquiry_images"("imagePath");
CREATE INDEX "marketing_inquiry_images_inquiryId_createdAt_idx" ON "marketing_inquiry_images"("inquiryId", "createdAt");

CREATE TABLE "marketing_inquiry_activities" (
  "id" TEXT NOT NULL,
  "inquiryId" TEXT NOT NULL,
  "adminId" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "marketing_inquiry_activities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketing_inquiry_activities_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "marketing_inquiries"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "marketing_inquiry_activities_inquiryId_createdAt_idx" ON "marketing_inquiry_activities"("inquiryId", "createdAt");
```

### B2. Campaign and sponsored placement records

Requires B1 plus `seo_articles` and `affiliate_products`.

```sql
CREATE TABLE "marketing_ad_settings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "frequency" INTEGER NOT NULL DEFAULT 7,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "marketing_ad_settings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketing_ad_settings_frequency_check" CHECK ("frequency" BETWEEN 6 AND 8)
);

CREATE TABLE "marketing_campaigns" (
  "id" TEXT NOT NULL,
  "inquiryId" TEXT NOT NULL,
  "imageId" TEXT,
  "articleId" TEXT NOT NULL,
  "productId" TEXT,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "placements" TEXT NOT NULL,
  "audience" TEXT NOT NULL,
  "specialty" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "approvedAt" TIMESTAMP(3),
  "approvedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "marketing_campaigns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketing_campaigns_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "marketing_inquiries"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "marketing_campaigns_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "marketing_inquiry_images"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "marketing_campaigns_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "seo_articles"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "marketing_campaigns_productId_fkey" FOREIGN KEY ("productId") REFERENCES "affiliate_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "marketing_campaigns_kind_check" CHECK ("kind" IN ('affiliate', 'sponsored_article', 'local_business', 'supplier', 'manufacturer', 'retailer', 'equipment_rental', 'workwear')),
  CONSTRAINT "marketing_campaigns_audience_check" CHECK ("audience" IN ('contractors', 'homeowners', 'both')),
  CONSTRAINT "marketing_campaigns_dates_check" CHECK ("endsAt" > "startsAt"),
  CONSTRAINT "marketing_campaigns_status_check" CHECK (
    ("status" = 'draft' AND NOT "enabled" AND "approvedAt" IS NULL AND "approvedBy" IS NULL) OR
    ("status" = 'approved' AND "approvedAt" IS NOT NULL AND "approvedBy" IS NOT NULL) OR
    ("status" = 'rejected' AND NOT "enabled" AND "approvedAt" IS NULL AND "approvedBy" IS NULL)
  ),
  CONSTRAINT "marketing_campaigns_affiliate_check" CHECK ("kind" <> 'affiliate' OR "productId" IS NOT NULL)
);
CREATE INDEX "marketing_campaigns_status_enabled_startsAt_endsAt_idx" ON "marketing_campaigns"("status", "enabled", "startsAt", "endsAt");
CREATE INDEX "marketing_campaigns_inquiryId_createdAt_idx" ON "marketing_campaigns"("inquiryId", "createdAt");

CREATE TABLE "marketing_ad_event_receipts" (
  "id" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "marketing_ad_event_receipts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "marketing_ad_event_receipts_createdAt_idx" ON "marketing_ad_event_receipts"("createdAt");
```

All new campaigns start as drafts and disabled. After migration, the administrative
Centre can be evaluated separately. Keep `MARKETING_ADS_ENABLED=false` and
`MARKETING_ADS_LIVE_APPROVED` unset until ad pricing, inventory and live placement
are explicitly approved. This package does not set prices or authorize competing
contractor ads.

## Bundle C — advanced Inspiration Feed

Dependencies: the already-approved base Feed schema, including `inspiration_posts`,
`inspiration_post_saves`, and `users`. Apply C1 before C2. C2 locks the two image
tables and backfills existing paths into the object registry; pause gallery writes
for the duration of that migration.

### C1. Galleries, collections and collection items

Source: `20261214170000_add_inspiration_galleries_collections`.

```sql
CREATE TABLE "inspiration_post_images" (
  "id" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "imagePath" TEXT NOT NULL,
  "reviewedAt" TIMESTAMP(3),
  "reviewedBy" TEXT,
  CONSTRAINT "inspiration_post_images_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inspiration_post_images_postId_fkey" FOREIGN KEY ("postId") REFERENCES "inspiration_posts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "inspiration_post_images_position_check" CHECK ("position" BETWEEN 1 AND 4),
  CONSTRAINT "inspiration_post_images_review_check" CHECK (("reviewedAt" IS NULL) = ("reviewedBy" IS NULL))
);
CREATE UNIQUE INDEX "inspiration_post_images_imagePath_key" ON "inspiration_post_images"("imagePath");
CREATE UNIQUE INDEX "inspiration_post_images_postId_position_key" ON "inspiration_post_images"("postId", "position");

CREATE TABLE "inspiration_collections" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inspiration_collections_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inspiration_collections_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "inspiration_collections_id_userId_key" ON "inspiration_collections"("id", "userId");
CREATE UNIQUE INDEX "inspiration_collections_userId_name_key" ON "inspiration_collections"("userId", "name");

CREATE TABLE "inspiration_collection_items" (
  "collectionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inspiration_collection_items_pkey" PRIMARY KEY ("collectionId", "postId"),
  CONSTRAINT "inspiration_collection_items_collection_fkey" FOREIGN KEY ("collectionId", "userId") REFERENCES "inspiration_collections"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "inspiration_collection_items_save_fkey" FOREIGN KEY ("postId", "userId") REFERENCES "inspiration_post_saves"("postId", "userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "inspiration_collection_items_postId_userId_idx" ON "inspiration_collection_items"("postId", "userId");
```

### C2. Image-object registry and inventory

Source: `20261214180000_add_inspiration_image_registry`. Run this transaction
without concurrent gallery writes.

```sql
BEGIN;
CREATE TABLE "inspiration_image_objects" (
  "pathname" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "state" VARCHAR(16) NOT NULL DEFAULT 'pending',
  "nextCheckAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inspiration_image_objects_pkey" PRIMARY KEY ("pathname"),
  CONSTRAINT "inspiration_image_objects_state_check" CHECK ("state" IN ('pending', 'attached', 'deleting'))
);
CREATE INDEX "inspiration_image_objects_nextCheckAt_idx" ON "inspiration_image_objects"("nextCheckAt");
CREATE INDEX "inspiration_image_objects_ownerId_idx" ON "inspiration_image_objects"("ownerId");

LOCK TABLE "inspiration_posts", "inspiration_post_images" IN SHARE MODE;
INSERT INTO "inspiration_image_objects" ("pathname", "ownerId", "state", "nextCheckAt")
SELECT p."imagePath", p."authorId", 'attached', CURRENT_TIMESTAMP
FROM "inspiration_posts" p
WHERE p."imagePath" IS NOT NULL AND EXISTS (
  SELECT 1 FROM "inspiration_post_images" i WHERE i."postId" = p."id"
)
UNION
SELECT i."imagePath", p."authorId", 'attached', CURRENT_TIMESTAMP
FROM "inspiration_post_images" i JOIN "inspiration_posts" p ON p."id" = i."postId";
COMMIT;
```

After verification, `INSPIRATION_GALLERY_DATABASE_READY` and
`INSPIRATION_COLLECTIONS_DATABASE_READY` may be considered for activation. Keep
image reconciliation disabled until the cleanup job, storage permissions and
deletion behavior are verified; gallery uploads require both the gallery schema
and image reconciliation gates.

## Feature gates after approval

Set a database-ready flag only after the corresponding Production schema is
verified. These are release controls, not approval to turn them on automatically.

- Core Virtual Office: `CONTRACTOR_CRM_ENABLED`,
  `CONTRACTOR_CRM_DATABASE_READY`, `JOB_APPOINTMENTS_ENABLED`,
  `JOB_APPOINTMENTS_DATABASE_READY`, `CONTRACTOR_CUSTOMER_APPOINTMENTS_ENABLED`,
  `CONTRACTOR_FINANCES_ENABLED`, `CONTRACTOR_FINANCES_DATABASE_READY`,
  `CONTRACTOR_FINANCE_QUOTES_ENABLED`, and
  `CONTRACTOR_FINANCE_QUOTES_DATABASE_READY`.
- Receipt photos: `CONTRACTOR_RECEIPTS_ENABLED` and
  `CONTRACTOR_RECEIPT_REGISTRY_DATABASE_READY`, after private storage verification.
- Optional CRM extensions: `CONTRACTOR_CUSTOMER_NOTES_ENABLED` and its database
  flag; private projects/finances/appointments each require their existing
  feature and database-ready flags.
- Marketing records/intake: `MARKETING_DATABASE_READY`,
  `MARKETING_INTAKE_ENABLED`, `MARKETING_INTAKE_LIVE_APPROVED`, and
  `MARKETING_CAMPAIGNS_DATABASE_READY`. Keep image uploads off until storage and
  advertiser-asset permission handling are verified.
- Sponsored ads: keep `MARKETING_ADS_ENABLED` false and
  `MARKETING_ADS_LIVE_APPROVED` unset.
- Advanced Feed: `INSPIRATION_GALLERY_DATABASE_READY`,
  `INSPIRATION_COLLECTIONS_DATABASE_READY`, and
  `INSPIRATION_IMAGE_REGISTRY_DATABASE_READY` only after SQL verification.
  Keep `INSPIRATION_IMAGE_RECONCILIATION_ENABLED` off until its operational checks
  pass.
- Do not enable SEO drafting, paid receipt AI, paid AI credits, subscriptions,
  billing changes, credit pricing, customer balance changes, or any unrelated
  production migration through this package.
