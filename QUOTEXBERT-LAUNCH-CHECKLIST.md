# QuoteXbert launch checklist

Planning baseline: `development/unified-quote-assistant` at `5d80bf6`,
2026-12-12. This is the single launch execution checklist; the
[master roadmap](docs/QUOTEXBERT-MASTER-ROADMAP.md) and
[development handoff](docs/DEVELOPMENT-HANDOFF.md) retain detailed evidence and
historical context. Where older status entries conflict, use the newer
feature-specific entries and verify the actual target before acting.

**No item below authorizes a deployment, schema change, paid service,
communications, purchase, or flag change.** Code in a branch is not evidence
that it is deployed, enabled, compatible with production, or accepted by users.
Later phase entries distinguish owner-reported findings from checks performed
in this session. Effective flags and production application journeys still
require verification. Existing live billing or email must not be presumed
disabled or changed. Preserve existing customers and services.

## Isolated Preview preparation: 2026-12-12

- Candidate `6b2899d5` is synchronized with the remote development branch.
  Its existing Preview is not isolated and cannot sign in with the production
  Clerk keys on a Preview domain; it is not evidence of authenticated testing.
- The existing free-plan Neon QA project `frosty-cell-09946767`, branch
  `br-shiny-smoke-bddg3yfl`, was reactivated without an upgrade. It had zero
  users, quotes and saved projects before the website compatibility columns
  and Feed schema were applied **only to QA**. The 12 Feed tables matched
  production across 177 selected column, constraint and index metadata
  entries. This comparison does not establish full application compatibility.
- Existing private Preview Blob store `quotexbert-private-photo-test` was
  identified for isolated tests. No application-level upload, authorized
  retrieval, anonymous denial or cleanup has been verified yet.
- The accessible QuoteXbert Stripe sandbox returned no registered v1 webhook
  endpoints or v2 event destinations in read-only test-mode listings. Signed
  delivery and live webhook configuration remain unverified. No charges or
  customer communications were made.
- On the `development/unified-quote-assistant` Preview branch only, configured
  the existing Clerk development keys, QA database connection, Stripe sandbox
  key, private Preview Blob store ID and manual Feed test flags. The effective
  deployed values, isolated Blob authorization and authenticated journeys
  still require verification. Production environment settings were not changed.
- The Vercel project exposes its email and OpenAI keys to all environments.
  Isolated Preview now explicitly disables outbound Resend email and OpenAI
  clients and direct transcription/visualizer calls; Production behavior is
  unchanged. Focused safeguards, bulk-email regression, Feed comment
  permissions and TypeScript validation passed. Do not deploy the Preview
  without these guards and verified branch-scoped isolation.
- For Preview `fb5a0a65`, the owner reported the deployment ready and the
  fictional Clerk development accounts created. The sign-in page displays
  Clerk Development mode. The unauthenticated database health endpoint
  reported zero users, matching the recorded empty QA baseline and differing
  from the previously recorded production baseline of 155; this does not
  independently identify the connected database. The public Feed API
  returned an empty list.
- After sign-in, the Preview health endpoint reported one user and a read-only
  query of the separate QA database matched the authenticated Preview profile
  by its exact user ID and creation timestamp. This verifies the active
  database connection without a separate test write. Deployment-specific
  runtime logs reported that outbound email was disabled in isolated Preview;
  other provider isolation and flags still require verification.
- The initial administrator account was not changed; its homeowner role
  selection was refused. The owner subsequently created separate fictional
  Clerk Development homeowner and contractor accounts. The Preview profile
  identified the fictional homeowner, whose homeowner onboarding succeeded.
- The homeowner saved a clearly labeled fictional project privately and saw
  it in saved projects. Messages opened with no conversations; the Feed
  loaded empty and its submission form opened. The homeowner's attempt to
  view the moderation queue returned Forbidden. These initial checks did not
  verify sending messages, job publication, image upload or moderation.
- Following approval, the fictional saved project was posted to the Preview
  job board and its homeowner detail page showed it open for applications.
  A neutral synthetic image was submitted for Feed review; the success
  message reported it pending review, and the Feed remained empty. This
  establishes neither authorized image retrieval nor moderation.
- The signed-in QA Contractor could see a redacted Handyman job in Toronto
  on the job board, locked until a matching category subscription. The
  contractor's Messages page loaded with no conversations and said accepting
  a lead is required to start one. The contractor was forbidden from viewing
  the Feed moderation queue; the unapproved post remained absent from the Feed.
  The proposed contractor plans were explicitly marked unavailable for purchase.
- A read-only QA query confirmed that the fictional Handyman job is published
  and open, and the active fictional contractor has no subscription records.
  The Preview administrator sign-in page was opened in Clerk Development mode.
- With explicit owner approval, one non-billable Handyman entitlement was
  inserted for the fictional contractor in the isolated QA database only.
  Its seven-day access window ends `2026-12-19 22:19:32` UTC. After the
  contractor signed in, the fictional Handyman job's details and Accept Job
  control were available. The contractor then accepted that job and the
  application opened a conversation with QA Homeowner. A fictional manual
  quote for $750 ($500 labor and $250 materials) was sent and displayed as
  Sent on the contractor side. QA Homeowner also saw the sent $750 quote in
  the matching conversation, confirming delivery. Attempts to open its details
  through computer control produced no visible change; a manual check is
  needed to distinguish an application issue from a control issue. Acceptance
  remains unverified. No test message has been sent.
- McAfee WebAdvisor reported blocking unidentified potentially risky content
  on the subscription page; no protection was disabled or bypassed. The exact
  blocked resource and its effect on checkout have not been established.
- The existing `/api/webhooks/stripe` handler processes subscription, invoice,
  checkout and gated credit-related events; `/api/stripe/webhook` handles
  payment-intent outcomes for lead charge records. Both verify signatures
  with `STRIPE_WEBHOOK_SECRET`. Stripe documents a unique signing secret per
  event destination, so independently registered destinations need matching
  endpoint-specific verification configuration. Actual production endpoint
  registration and signed delivery are unverified; no payment settings changed.
- **Still blocked:** verify homeowner quote details and acceptance, two-way
  messaging and project status updates, then Feed moderation and interactions
  with the required accounts. Verify application-level storage authorization,
  effective flags, cron behavior and rollback before requesting deployment
  approval. Preview storage success alone would not prove production Blob/OIDC
  access. Verify sandbox webhook delivery without altering live payment settings.

## Deployment blocker follow-up: 2026-12-12

- The existing private production-linked Blob store accepted one synthetic
  8-by-8 PNG through the authenticated Vercel dashboard. The dashboard could
  display it, its direct URL returned 403 without authorization, and the
  test Blob and local image were deleted. This validates dashboard access, not
  application upload, authorized retrieval or deletion using deployment OIDC.
  Verify those operations and moderation image access in a controlled deployed
  environment before activating Feed.
- Missing optional SEO and Amazon schemas now fail closed with explicit 503
  responses rather than querying unavailable settings, event or proposal
  tables. Amazon settings controls are disabled when settings cannot load.
  Manual Feed submissions and bundle edits without guide proposals remain
  independent of these settings. Static-blog recommendations and manually
  supplied approved tagged links remain available; database-backed article
  recommendations are unavailable until the SEO publishing schema is ready.
  Keep `SEO_PUBLISHING_SCHEMA_READY`,
  `AMAZON_ASSOCIATES_SETTINGS_DATABASE_READY`, and
  `SEO_CONTENT_UPDATE_PROPOSALS_DATABASE_READY` unset or false until their
  respective schemas and integrations have been separately verified and
  approved; the latter two also require the first flag.
- Read-only production metadata matched the scalar column-name sets for 17
  core models: users, contractor profiles, leads, job applications and
  acceptances, threads, messages, notifications, conversations and messages,
  quotes and items, contractor subscriptions, payment methods, transactions,
  saved projects and Stripe webhook logs. This does not establish column types,
  constraints, all enabled query paths, or provider and data compatibility.
  The remaining missing models and enabled-path dependencies still need
  targeted verification; no additional schema change is authorized.
- On the currently deployed rollback version, anonymous read-only requests
  returned 200 for `/sign-in`, 401 for homeowner jobs, quotes, conversations
  and subscriptions, and the expected 410 for the deprecated `/api/payments`
  endpoint. These are not authenticated journey, Stripe, webhook or payment
  tests. Earlier focused mocked authorization/security tests and this
  increment's seven targeted Feed/SEO tests passed; the clean production build
  generated 1,699 pages and separate TypeScript validation passed. Lint is
  skipped by the build. No live charge, customer communication or migration
  was performed.
- **Still blocked for deployment approval:** verify candidate effective flags
  and existing cron behavior; resolve or explicitly gate any remaining
  enabled paths dependent on missing schema; verify authenticated job, quote,
  messaging and subscription journeys and payment/webhook configuration
  without charges or customer contact; verify deployed Blob/OIDC operations;
  and validate rollback. Feed activation requires separate approval. Before
  future Prisma migrations, reconcile the manually applied partial batches
  through a separately reviewed and rehearsed plan; do not replay them or
  mark partial historical migrations complete.

## Final deployment preparation: 2026-12-12

- Read-only Neon table inventory after the approved batches contains 59 public
  tables including migration history. Comparing the generated Prisma model
  names with that inventory leaves **46 model tables absent**. This compares
  table names only, not complete columns, constraints, or every enabled query.
  No migration, recovery branch, deployment or production setting was changed.
- A concrete remaining dependency is absent `seo_publishing_settings` and
  `seo_publishing_events`: Feed Amazon settings return 503 without them;
  database-backed blog product recommendations query the missing event table.
  Existing proposals [SEO publishing schema](docs/proposals/seo-publishing-schema.sql)
  and [Amazon settings columns](docs/proposals/amazon-associates-settings.sql)
  are reference material only, not an approved or rehearsed production batch.
  Do not set `SEO_PUBLISHING_SCHEMA_READY` or enable SEO automation. Manual
  Feed moderation uses the applied Feed tables, but full production journeys
  and the dependent affiliate administration remain unverified.
- Vercel shows a **private** Blob store linked to Production and Preview and
  `BLOB_STORE_ID` configured for those environments. System environment
  variables are enabled. Feed media uses that production store ID with a
  Vercel OIDC token; connection metadata does not prove deployment-time OIDC
  access, actual private upload/read/delete, or moderation image access.
  Those require an approved, controlled end-to-end test and cleanup; do not
  expose credentials or assume the Preview-only ID is the production ID.
- The displayed project environment-variable list did not show Feed-enable
  or content-automation flags, and the Shared tab showed no linked variables.
  Actual values in the prospective deployment have not been independently
  verified. Code requires explicit Feed flags and, separately, explicit live
  approval flags for scheduled Feed and SEO publishing and SEO drafting.
  Existing digest, follow-up, onboarding and relisting crons are independent
  and can send notifications or update data; preserve their existing behavior
  and verify it before any deployment.
- A cache-cleared production build succeeded with 1,699 static pages, followed
  by separate TypeScript validation. The build configuration skips its own
  type and lint checks; lint was not run. Focused Feed privacy, homeowner-only
  comment authorization, image review, media, scheduling, cron authorization,
  notification ownership, messaging, homeowner jobs, job-board, quote,
  subscription and payment authorization tests passed. These use mocks or
  local fixtures and do not establish live service behavior. An outdated
  messaging test harness was updated to supply middleware globals without
  weakening its original same-origin redirect assertion.
- **Deployment approval request is not yet safe to present.** The current
  `live` head `b1aaa5c6` is an ancestor of development, but the currently
  deployed rollback reference is `dpl_HZteu9fbS1kyrQMG7XKqMrp5GZq6` at
  `bfc80bb`, not that branch head. The candidate differs from the deployed
  code by hundreds of files. Verify enabled-path/database compatibility,
  effective configuration, private Blob operations, authenticated customer
  journeys and rollback before requesting approval to fast-forward `live`.
  Feed activation requires separate approval and controlled moderation and
  image tests. Never replay the approved SQL or mark its partial historical
  migrations complete; plan and rehearse reconciliation separately.

## Production migration execution: 2026-12-12

- The owner explicitly approved the two exact SQL hashes below and an isolated
  recovery rehearsal with no additional charges. The Neon project showed the
  Free plan, 10 included branches, 1 GB storage and 100 compute hours per
  project, with sufficient displayed usage headroom. No plan was changed.
- Created disposable branch `br-empty-wind-ahg5ur5r` from recovery branch
  `br-ancient-violet-ahi94em3`. It restored the selected 862-entry schema
  fingerprint and the original 155 users, 67 quotes, 5 projects and 2
  migration records. Both batches committed there separately; explicit rollback
  and deliberate-error rollback tests left no probe tables. The disposable
  branch was subsequently deleted; the recovery branch remains. A complete
  restore into the live endpoint and domain rollback were **not** performed.
- Production target was Neon project `frosty-rice-23069632`, branch
  `br-winter-rain-ahov6rvc`, database `neondb`. The compatibility batch
  committed at approximately 17:03:53 UTC; the Feed batch committed at
  approximately 17:05:29 UTC. Each used its own transaction with a 5-second
  lock timeout and a 60-second per-statement timeout. Exact canonical LF
  SHA-256 hashes were checked before execution. No other migration was run.
- Post-checks found the three nullable columns and two validated null guards,
  12 Feed/catalogue tables, 35 valid indexes and 23 validated foreign keys.
  The selected 1,056-entry schema fingerprint
  `f6fe975543fdb359a1d2dfd22def906a` matched the rehearsed branch. Counts and
  aggregate row digests of users, quotes, saved projects, contractor and
  visualizer subscriptions, payment methods and transactions matched before
  and after both batches; the added compatibility fields were excluded from
  those digests. This is not a full data or functional acceptance test.
  Public homepage and the existing `/sign-in` page returned HTTP 200.
- `_prisma_migrations` remains unchanged with two completed records. These
  manually applied partial changes **must be reconciled before future Prisma
  migrations**; do not reapply the SQL or mark partial historical migrations
  complete. The null guards keep the private-project and AI-approval fields
  disabled. No deployment, Feed activation, billing, paid automation or
  external communication was performed.
- **Not ready for deployment approval:** the full development release still
  has many missing models and unverified enabled paths, Blob/OIDC access,
  effective feature gates and cron behavior. The old deployment remains the
  rollback reference, but alias rollback and authenticated customer journeys
  have not been tested. Verify these and prepare a compatible release before
  requesting a separate production deployment approval. Feed activation
  remains separately gated on storage, moderation, security and owner approval.

## Applied launch SQL batches

Before these batches, the owner reported an independent comparison against
commit `8ad40b0`: 47 production tables including migration history, 104 application models, 58
missing model tables, and absent `quotes.aiTaskApprovalId`,
`saved_projects.privateCustomerId` and
`saved_projects.contractorQuotedValueCents`. These are supplied findings,
not queries performed by this session; full column definitions, constraints,
indexes, permissions and the other 58 tables still require verification.

The two files below record the exact SQL already approved and applied as
described above. They are **not authorization to run them again**:

1. [Manual Inspiration Feed and catalogue](docs/proposals/launch-inspiration-feed.sql):
   exact historical 12-table SQL, with indexes and foreign keys, requiring
   compatible existing `users`, `portfolio_items` and `seo_articles` keys.
   The normalized table, index and foreign-key DDL matches all 58 corresponding
   statements generated offline from the current Prisma schema. The admin
   moderation workflow needs `inspiration_content_bundles`. The 12-table
   batch also supports existing affiliate/article management; narrower public
   Feed-only scope has not been approved or independently proven sufficient.
   Canonical LF SHA-256:
   `f7e0ac14c73b44b150636810e18f29ba9719120ccec05c7284b025a9812b0c5e`.
2. [Existing website compatibility](docs/proposals/launch-website-compatibility.sql):
   adds only the three nullable columns listed above and CHECK constraints
   keeping them null. It leaves `saved_projects.homeownerId` unchanged and
   intentionally does **not** create the AI approval or private CRM tables,
   foreign keys or private-project index. This supports ordinary scalar quote
   and homeowner-project operations, not AI approvals, private projects or
   other missing-model features. Those features must remain disabled and need
   separately approved complete schema and removal/replacement of the guards.
   The missing quote column is a plausible cause of the reported HTTP 500, but
   production logs are needed to confirm it. Canonical LF SHA-256:
   `365f216f25639c4d639d9215027eb2258064fa74a5f7f6076f870522d7f0c3e1`.

The existing `20261207200000_add_contractor_ai_task_approvals` and the private
project proposals also add these columns. **Do not run them unchanged after
the compatibility batch**: first prepare reviewed follow-on DDL that removes
the guards and adds all necessary tables, indexes, foreign keys and checks
without re-adding the columns. Reconcile Prisma migration-history registration
and checksums explicitly; do not mark a partially applied migration complete or
run the entire pending history. The compatibility guards intentionally differ
from the final Prisma relational schema while those workflows are disabled.

Both exact proposals passed a guarded disposable PostgreSQL 17 rehearsal using
only `0_init` and `20261104130000_add_seo_article_workflow` plus fictional
pre-existing quote/project rows. Tests exercised data preservation, null guards,
12 Feed model column sets, declared indexes and foreign keys, representative
Feed interactions, moderation bundles and Prisma quote/project reads and
manual creates/updates. The identified disposable database was removed and
the local server stopped.
TypeScript passed. This is not a production replica, real Blob test, acceptance
test or proof that the remaining missing tables are safely gated.

Before any further production schema change, compare the current target catalog
and feature flags, assess locks, confirm recovery, and test old and new
application versions. The current deployment remains the rollback reference,
but alias rollback and a live-endpoint database restore are unverified. If a
batch must be reversed after accepting data, preserve Feed records, images and audit history;
do not drop populated columns/tables without a separately approved data plan.
Keep paid AI, billing and automatic publishing off. Enabling Feed and storage
requires separate approval and isolated integration/security tests.

## Phase 2: production access and approval plan

- **2026-12-12 authenticated read-only preflight:** Vercel confirms that
  `www.quotexbert.com` is assigned to READY deployment
  `dpl_HZteu9fbS1kyrQMG7XKqMrp5GZq6`, commit `bfc80bb`, from `live`.
  A rollback control is available but has not been tested. Neon confirms
  project `frosty-rice-23069632`, production branch
  `br-winter-rain-ahov6rvc` and database `neondb`. The owner independently
  reported that the Vercel production database hostname matches this compute;
  this session did not inspect the secret value.
- Neon confirms recovery branch `quotexbert-pre-launch-recovery-20261212`
  (`br-ancient-violet-ahi94em3`) has production as its parent. The owner
  reported recovery LSN `0/1C87AAB0`. Read-only queries on both branches
  returned 155 users, 67 quotes, 5 saved projects and 2 migration records;
  862 selected table, column, constraint and index catalog entries had matching
  fingerprint `088f4fc2e328c9c53a64b48da0b01c67`. This is not a full data
  comparison, a verified restore, or protection for writes after the branch
  point. The subsequent isolated recovery rehearsal is recorded above.
- Before the approved batches, production had completed `0_init` and
  `20261104130000_add_seo_article_workflow` only; their recorded checksums
  match the raw checkout bytes, not LF-normalized hashes. The three
  compatibility columns, their proposed guard constraints and Feed/catalog
  objects were absent. `saved_projects.homeownerId` is non-null text. The
  `users`, `portfolio_items` and `seo_articles` parent `id` columns are
  non-null text primary keys. No public relations or indexes with the
  proposed `inspiration_`, `affiliate_products` or
  `affiliate_product_articles` prefixes were found. Existing unrelated
  `affiliate_leads` and `affiliate_commissions` must be preserved. The SQL
  editor role can create in `public`, alter the existing target tables and
  reference the three parents. These are historical pre-execution findings;
  use the execution results above for the current batch status.
- The checked-out and remote development heads matched `53a0cc45` at this
  preflight; remote `live` was `b1aaa5c6`, an ancestor of development. Neither
  is the currently deployed commit. Do not send credentials or customer data
  in chat. Preserve the unrelated marketplace test edits.
- The two exact, separately approved transactions used the SQL files and
  canonical LF hashes listed above. The compatibility batch adds
  three nullable, null-guarded columns to existing tables; the Feed batch
  creates 12 initially empty tables and their indexes and foreign keys.
  Adding columns and foreign keys acquires locks on existing tables; verify
  target objects, privileges, traffic, lock and statement timeouts immediately
  before execution. Abort and roll back the transaction on any discrepancy.
- **History reconciliation:** Do not run `prisma migrate deploy` or `db push`
  against production and do not mark either historical migration as fully
  applied. The production execution record appears above. Leave
  `_prisma_migrations` unchanged unless a distinct
  reconciliation plan is reviewed and approved. Prepare and rehearse future
  canonical migrations against this intentionally partial schema, including
  the null guards, rather than re-adding the columns or tables.
- **Release blockers:** Verify rollback ability, real production Blob access,
  effective production feature flags, and compatibility
  of enabled paths with the many missing models. The release configuration
  adds scheduled Feed/SEO endpoints and changes SEO draft cadence; verify their
  effective gates before deployment. Existing digest and job-relisting crons
  may also perform notifications or updates; do not assume they are disabled
  or alter their existing production behavior without review. Deployment and
  Feed activation require separate approval after preflight.
- A private Vercel Blob store is listed as connected to Production and Preview.
  Production image code uses `BLOB_STORE_ID` and Vercel OIDC; actual
  deployment access and upload/read behavior have not been tested. The
  displayed production environment-variable list did not show the two Feed
  flags, but effective deployment configuration remains unverified.
- **Remaining inspection:** access to the same verified production branch
  with schema-only read permission, or a suitably redacted catalog report, is
  needed to confirm every relevant table, column, constraint, index, migration
  checksum and pre-existing/manual DDL. Compare these with the release Prisma
  client and enabled query paths, including ungated default selections. Do not
  send passwords, tokens, connection strings or customer data in chat.
- **Recovery:** maintain the verified recovery branch and six-hour PITR;
  confirm recovery freshness and live restoration procedure before further
  schema changes. Check that the existing deployment
  can be reassigned to the domain and that old code remains compatible with
  any proposed new schema. Creating a backup, restore, branch or changing an
  alias requires the owner's separate approval and any applicable cost review.
- **Minimum changes:** the approved Feed and compatibility batches have
  been applied; the full release's additional database requirements remain
  unverified. The dependency-ordered analysis below is historical. The
  12-table #31 Feed migration must not be reapplied: it includes Feed
  interactions, affiliate links and content bundles and references `users`,
  `portfolio_items` and `seo_articles`. Basic Feed queries also access product
  links and interaction counts. Manual Feed requires both
  `INSPIRATION_FEED_ENABLED` and `INSPIRATION_DATABASE_READY`, plus verified
  private Blob storage and moderation; scheduled publishing and paid AI remain
  off. Preview writes additionally require isolated-preview write flags.
- **Remaining release order:** (1) verify enabled query paths, missing-model
  compatibility, effective feature and cron gates, and private Blob/OIDC
  behavior without changing production; (2) prepare a release candidate and
  rollback procedure, including handling data written since the recovery
  point; (3) if further schema changes are necessary, rehearse and seek
  separate owner approval for their exact SQL; (4) request separate approval
  to deploy compatible code with new features off, then verify the domain and
  authorized account journeys; (5) seek separate approval before enabling
  and testing manual Feed. Stop on incompatibility or unexpected cost. No
  billing change, paid generation or automatic publishing is approved.

### Historical migration approval analysis — not executable authorization

The reported migration records identify history, **not** the complete live
schema. Offline comparison of the first two migration files with the current
Prisma models found numerous tables and two existing-table column differences;
this is an inventory to verify against production, not a production schema
dump. In particular, the `bfc80bb` *source* schema already contains Feed and
credit models, although the pre-batch live database had no Feed tables. A
source-to-source diff alone would therefore miss real drift. Never run the
offline diff, `prisma migrate deploy`, `db push`, or all pending migrations
against production as a shortcut.

#### First: manual Feed and moderation

1. Verify the actual definitions and keys of `users`, `portfolio_items` and
   `seo_articles`, plus the absence of all 12 candidate tables and conflicting
   indexes. Review the prepared Feed proposal above, copied from the
   [historical candidate](https://github.com/brandsagaceceo/quotexbert/blob/2325576368410f017643939ff0269670a86b911f/prisma/migrations/20261203200000_add_inspiration_feed_and_catalog/migration.sql),
   without merging PR #31. It creates:
   - Parents: `inspiration_posts`, `affiliate_products`.
   - Post/user interactions: `inspiration_comments`, `inspiration_post_likes`,
     `inspiration_post_saves`, `inspiration_follows`, `inspiration_blocks`,
     `inspiration_reports`, `inspiration_moderation_events`.
   - Links/workflow: `inspiration_post_products`, `affiliate_product_articles`,
     `inspiration_content_bundles`. Bundle/article foreign keys refer to
     `seo_articles`; post authors and portfolio links refer to existing parent
     tables. Preserve the candidate's unique keys, indexes and foreign keys.
2. The public Feed queries product links, likes and comments. More importantly,
   the admin overview reads `inspiration_content_bundles`, and moderation
   unconditionally updates it even for a manually submitted post. Omitting
   bundles breaks moderation. `affiliate_product_articles` is used for
   article/product management; it is not shown to be needed for basic manual
   post moderation. The 12-table candidate is a coherent review unit, **not a
   proven irreducible minimum**. Offline comparison found its column names and
   definitions match current Prisma for all 12 tables; indexes, foreign keys,
   checks, actual production drift and every selected workflow still need
   verification. Manual Feed does not intrinsically require the prior PR SEO
   proposal migration; do not assume all historical PR dependencies must run.
3. New empty tables should not rewrite existing user, portfolio or article
   rows, but parent-key conflicts, table/index name collisions, lock duration,
   permissions, storage and production traffic must be checked. Test with
   isolated real private Blob storage and authorized accounts. Keep both Feed
   readiness flags off until the schema, review workflow and storage pass.
   Paid generation and scheduled publishing remain off.
4. Rollback: disable Feed writes and flags, preserve/export any newly created
   posts, reports, moderation records, product links and images under the
   approved retention policy; revert the application/alias only after checking
   compatibility. Drop new objects in reverse dependency order only if no
   accepted data would be lost and the owner separately approves; otherwise use
   an audited forward fix or verified isolated restore. Table removal does not
   remove Blob objects.

#### Second: existing quote and saved-project compatibility

- **Potential quote failure:** `quotes.aiTaskApprovalId` is absent from the
  first two migration files, but current `prisma.quote.findMany` in
  `/api/quotes` uses `include` without restricting scalar fields. If the
  actual column is absent, the generated client may query it and fail. This is
  a testable hypothesis for the reported HTTP 500, not a diagnosis. The owner
  reported the column was missing; it now exists with a null guard. Capture
  redacted application error evidence before attributing the reported error.
- The checked-in exact candidate
  [`20261207200000_add_contractor_ai_task_approvals`](prisma/migrations/20261207200000_add_contractor_ai_task_approvals/migration.sql)
  creates `contractor_ai_task_approvals`, adds nullable `quotes.aiTaskApprovalId`,
  its unique index and foreign keys to approvals, `users` and `conversations`.
  It does not activate AI. Check for manually applied objects and duplicate
  constraints; adding/indexing a column on a populated `quotes` table takes
  locks and must be rehearsed. A nullable-column-only compatibility patch is a
  possible smaller alternative **only** if all writes are disabled and its
  later reconciliation with this migration is explicitly designed; do not
  apply both versions. Roll back by reverting code first; never drop the
  column or approval records once populated without an approved data plan.
- For `saved_projects`, the existing
  [`contractor-customers.sql`](docs/proposals/contractor-customers.sql) creates
  the referenced `contractor_customers` table. Then
  [`contractor-private-saved-projects.sql`](docs/proposals/contractor-private-saved-projects.sql)
  makes `homeownerId` nullable, adds nullable `privateCustomerId`, its foreign
  key/index, and owner/publishing checks.
  [`contractor-job-financial-entries.sql`](docs/proposals/contractor-job-financial-entries.sql)
  creates the finance table; after both prerequisites,
  [`contractor-private-project-finances.sql`](docs/proposals/contractor-private-project-finances.sql)
  adds nullable `saved_projects.contractorQuotedValueCents` and extends
  `contractor_job_financial_entries` with `savedProjectId`, constraints and an
  index. These exact proposals are candidates, not checked-in Prisma
  migrations. Confirm existing rows satisfy each check and foreign key, and
  rehearse table scans and locks before approval.
- The compatibility proposal above adds the two nullable `saved_projects`
  columns with guards instead of enabling the private workflow. It remains
  **unapproved**: confirm catalog, all read/write paths, constraints,
  no private-project writes and a migration-history strategy first. Do not
  subsequently run proposals that add the same columns unchanged. For full
  private projects, the owner/customer checks and finance dependencies above
  remain necessary. Before restoring `homeownerId NOT NULL` on rollback,
  account for every private-owned row; dropping columns or finance tables can
  destroy project, customer or financial history. Prefer compatible forward
  repair or a verified restore over destructive rollback.

#### Other checked-in migration candidates — conditional, not a batch

All entries below are unrecorded according to the supplied migration history;
their tables may nevertheless already exist from manual DDL. Each exact file is
under `prisma/migrations/<name>/migration.sql`. Apply none merely because it
appears here. Reconcile checksums, privileges, schema, data and feature gates;
retain ledgers and customer records on rollback. A separately approved change
may include only its reviewed prerequisites:

| Candidate, in prerequisite order | Tables touched | Data risk / rollback |
| --- | --- | --- |
| `20261206180000_add_contractor_credit_ledgers` | `lead_credit_wallets`, `lead_credit_transactions`, `ai_credit_wallets`, `ai_credit_transactions` | New financial ledgers; preserve balances and transactions, never drop after use. |
| `20261206190000_add_job_appointments` | `job_appointments` | Independent of credit chain; preserve appointments and verify parent user/job keys. |
| `20261207100000_add_credit_ledger_sources` | `lead_credit_transactions`, `ai_credit_transactions` | Requires the first ledger migration; defaults/indexes affect existing ledger rows and locks. |
| `20261207110000_add_universal_credit_wallet` | `universal_credit_wallets`, `universal_credit_transactions` | New financial records; preserve and reconcile all balances on rollback. |
| `20261207120000_split_universal_credit_allocations` | `universal_credit_wallets`, `universal_credit_transactions` | Requires universal wallets; explicitly aborts for nonzero balances or any transactions and drops `balanceCredits`. Never bypass its check; restore/reconcile balances before reversal. |
| `20261207130000_add_lead_credit_refund_reviews` | `lead_credit_refund_requests` | Requires lead transactions; preserve refund history and referenced ledger rows. |
| `20261207140000_add_contractor_introductory_trials` | `contractor_introductory_trials` | Trial/subscription identifiers and customer state must be retained and reconciled. Does not authorize trials. |
| `20261207150000_support_universal_lead_credit_refunds` | `lead_credit_refund_requests` | Requires refund requests and universal transactions; adds exclusive-source check and foreign key. Validate existing rows and preserve both sources. |
| `20261207160000_add_contractor_autopilot` | `contractor_autopilot_settings`, `contractor_autopilot_runs` | Preserve settings/run history and validate parent user/conversation/message references. No automation approval. |
| `20261207170000_add_autopilot_settings_revision` | `contractor_autopilot_settings` | Requires settings table; adds a defaulted revision; preserve revision semantics on rollback. |
| `20261207180000_track_autopilot_usage_stats` | `contractor_autopilot_runs` | Requires runs table; preserve usage/cost data. |
| `20261207190000_add_ai_credit_balance_alerts` | `contractor_autopilot_settings`, `ai_credit_alert_deliveries` | Requires settings; preserve alert/deduplication history and do not enable email. |
| `20261207200000_add_contractor_ai_task_approvals` | `contractor_ai_task_approvals`, `quotes` | Quote compatibility candidate above; validate existing columns/indexes and preserve approval references. |
| `20261207210000_add_contractor_monthly_credit_topups` | `contractor_monthly_credit_topups` | Preserve billing and idempotency records; no top-up activation. |
| `20261207220000_add_contractor_autopilot_drafts` | `contractor_autopilot_runs` | Requires runs table; preserve draft content. |
| `20261212090000_add_voice_receptionist_admin` | `voice_receptionist_settings`, `voice_receptionist_calls` | Voice is deferred; preserve any existing call/retention records and do not enable service. |

#### Review-only SQL proposals — optional feature dependencies

These are not included in the recorded Prisma history. Verify actual schema,
assemble one immutable reviewed migration per approved scope, and do not run
overlapping create and upgrade proposals together:

- Customer office: `contractor-customers.sql` precedes
  `contractor-customer-notes.sql`, `contractor-customer-appointments.sql` and
  private project references. `contractor-customer-inquiry-links.sql` creates
  its own links table. The current customers CREATE already contains the
  columns in `contractor-customer-follow-up-reminders-upgrade.sql` and
  `contractor-customer-inquiry-consent-upgrade.sql`; the current appointments
  CREATE already contains `confirmationRevision` from
  `contractor-customer-appointment-confirmation-upgrade.sql`.
  `contractor-private-project-appointments.sql` additionally needs customer,
  appointment and private-project schemas.
- Finance/receipts: `contractor-job-financial-entries.sql` precedes
  `contractor-receipt-ai-results.sql`, `contractor-receipt-object-registry.sql`
  and `contractor-private-project-finances.sql`;
  `contractor-private-project-receipts.sql` later removes a no-receipt check.
  `contractor-job-finance-quotes.sql` references existing users, leads and
  quotes. Keep receipts disabled until storage reconciliation/retention is
  ready; preserve all entries and private objects.
- Change orders and milestones: `job-change-orders.sql` precedes
  `private-project-job-change-orders.sql`, which also needs customers and
  saved projects. `saved-project-milestones.sql` precedes
  `saved-project-milestone-shares.sql` and
  `contractor-private-milestone-confirmations.sql`.
  `contractor-private-project-completions.sql` needs customers and saved
  projects. The change-order upgrade relaxes non-null constraints and adds
  ownership/check constraints: validate every existing row before adding
  checks, and retain approvals/tokens/history on rollback.
- Office extensions: `contractor-autopilot-material-rates.sql`,
  `contractor-autopilot-conversation-pauses.sql`,
  `contractor-autopilot-service-areas.sql`, and
  `contractor-quote-follow-ups.sql` use existing users/conversations/quotes.
  The current follow-ups CREATE already contains `remindedFor`, so do not also
  apply `contractor-quote-follow-up-reminders-upgrade.sql`.
- Deferred property expansion: `homeowner-properties.sql` precedes
  `homeowner-property-records.sql` and `homeowner-property-documents.sql`;
  records precede `homeowner-property-record-cost-basis.sql` and
  `homeowner-property-record-projects.sql`, while documents precede
  `job-progress-photo-shares.sql`. Preserve ownership, document registry,
  erasure queue and Blob records. Do not activate deferred expansion.
- Optional SEO: `seo-publishing-schema.sql` creates settings/events;
  `amazon-associates-settings.sql` adds the current tag/schedule fields and
  requires settings. `seo-content-update-proposals.sql` is for article/bundle
  review, not basic manual Feed. The historical PR SEO controls also create
  settings/events, add `seo_articles.scheduleSource` and impose a different
  weekly-limit check: reconcile rather than applying both. Preserve editorial
  history and do not enable automatic publishing.

All destructive rollback or restoration changes require separate approval.
For every selected migration, record exact SQL and checksum, prerequisite
schema, preflight row/constraint checks, expected locks, compatible app
versions, isolated rehearsal, migration-history registration method and
forward/rollback plan. Obtain a fresh verified recovery point first.

## Phase 1 compatibility preparation results

- The local and GitHub development heads were `ba998e6` before this increment;
  GitHub `live` was `b1aaa5c` and the separate restoration branch was
  `683a889`. The public homepage returned HTTP 200; `/feed` and
  `/api/inspiration/posts` returned 404. These checks do not identify the
  deployed commit, database, effective flags or working customer journeys.
- Vercel authentication was unavailable. Historical GitHub status identifies
  successful `quotexbert-production` deployment `HZteu9fbS1kyrQMG7XKqMrp5GZq6`
  for commit `bfc80bb`; this is only a **candidate** recovery reference, not
  a verified current deployment or usable rollback. Preserve the existing
  deployment and verify its alias, commit and rollback before any release.
- Selectively integrated restoration commit `f6295a09`'s code and tests:
  required request parameters for both contractor GET handlers and
  request-time `/api/stats` with a real error instead of invented metrics.
  The restoration branch and its later documentation remain intact.
- A fresh isolated source snapshot built successfully, generating 1,699 static
  pages. Full TypeScript validation passed both there against freshly generated
  Next route types and in the development worktree. The Next build skips its
  type and lint checks; TypeScript was run separately and **lint was not run**.
- The two stale regression assertions were corrected. The retired quote
  generator's actual handler was separately tested for HTTP 410 without account
  or provider access; existing transaction ownership assertions were retained.
  Focused appointment, CRM, stats, marketplace isolation, job acceptance and
  notification ownership tests passed. These mocked/local results do not prove
  deployed behavior. The unrelated marketplace test edits remain unstaged.
- Historical `bfc80bb` versus the current Prisma schema shows new models and
  changes to `SavedProject`: nullable `homeownerId`, new nullable
  `privateCustomerId` and `contractorQuotedValueCents`. Some homeowner paths
  explicitly omit the new fields, but gates and selective queries do not prove
  whole-release compatibility. Most changes are review-only SQL proposals, not
  checked-in Prisma migrations. At the time of this phase, the Neon branch had
  not been matched to the Vercel target; see the later owner-reported match
  and migration findings above. Complete schema compatibility and a
  recoverable backup remain **unverified**.
- **Not ready to merge or release the whole development branch to `live`.**
  First obtain authenticated read-only deployment and target-database evidence,
  compare actual schema/query paths, and verify a restorable backup and rollback.
  The request-type fix, explicit stats failure and existing notification
  ownership fix are candidates for a smaller pre-migration release, not
  confirmed safe: verify their dependencies against the actual deployed
  baseline, rehearse and obtain owner release approval first.
- No production migration, deployment, flag, paid automation, billing or
  external communication was performed in this increment.

## Release controls and order

- [ ] Preserve the current production deployment and a verified rollback
  target; confirm the public-domain deployment's commit, aliases, GitHub
  integration, branch and environment scopes in Vercel. Confirm that `live`
  is the actual production branch before pushing or promoting. Do not rely on
  historical deployment IDs as a current rollback target.
- [ ] Preserve the separate recovery checkout and the unstaged
  `scripts/marketplace-test-isolation.test.ts` edit. Review the latter
  independently; do not stage, overwrite or silently discard it.
- [x] Selectively reconcile the code and tests from restoration commit
  `f6295a09` without replacing either branch or its documentation.
- [x] Resolve the two local regressions and run a clean isolated production
  build, full TypeScript and focused security/integration tests. This was not
  a deployed preview test. The `lint` script only prints “Linting disabled”;
  use a configured appropriate linter during final validation.
- [ ] Using the reported matched production database and migration history,
  verify the remaining actual schema, compare the candidate Prisma client's
  default-selected fields and SQL even for gated features, and check storage
  associations. Verify an encrypted, recoverable backup with a tested restore
  and documented point-in-time recovery. Six-hour retention and older branches
  are not a verified fresh backup.
- [ ] Rehearse each exact, dependency-ordered schema change against an isolated
  production-like copy, including existing data, locking, rollback and old/new
  application compatibility. Request **separate owner approval for each
  exact production schema change**. Never run all pending migrations, `db push`,
  seed, repair or cleanup commands against production by default. Some SQL is
  only a proposal, not a Prisma migration.
- [ ] Deploy the reviewed compatible code with new gates off, after owner
  release approval. Verify build logs, deployment commit, domain, core journeys,
  errors and rollback readiness; do not equate an HTTP 200 with a full release
  acceptance. Production test accounts, records, messages, uploads or cleanup
  require separate authorization and isolation.
- [ ] Activate only one approved, dependency-complete capability/cohort at a
  time, in this order: existing manual core; approved manual office/project
  features; Feed and manually reviewed content; approved credit and billing
  paths; approved AI actions; scheduled/automatic operations; voice and iOS
  only after their independent blockers are closed. Each step needs verified
  schema, configuration, isolated acceptance, owner approval, monitoring and a
  disable/rollback plan. Retain manual free workflows, separate lead and AI
  balances, and human approvals. Pause on unexpected charges or privacy errors.
- [ ] Monitor function invocations, CPU, errors, database and storage costs,
  cron executions, polling and support issues during each cohort. Earlier
  reductions are not verified production savings; prior short-window metrics
  did not establish the full-period cause of the earlier hosting suspension.
  Avoid broad cache changes until authenticated/private paths are tested.

## Shared configuration and test rules

Names below identify dependencies to **verify**, not values to copy or proof
that a variable is required for every route. Never put secrets in this file or
logs. Use environment-specific credentials and isolated test services.

- Core: `DATABASE_URL`; Clerk's `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`,
  `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SECRET` when webhook handling is used;
  verify the actual `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_BASE_URL` and
  `NEXT_PUBLIC_URL` consumers and Clerk redirect/domain configuration.
  Confirm `ADMIN_EMAILS`/`ADMIN_TOKEN` usage and administrative authorization.
- Private files/images: verify `BLOB_READ_WRITE_TOKEN`,
  `PRIVATE_BLOB_STORE_ID`/`BLOB_STORE_ID` as used by the selected path, actual
  private store association, access policy, upload limits, lifecycle, cost and
  restore. Optional legacy S3 uses `S3_ENDPOINT`, `S3_BUCKET`,
  `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`; do not assume both stores are
  required. Test with approved isolated storage.
- Email/cron: `CRON_SECRET`, `RESEND_API_KEY`, sender configuration
  (`FROM_EMAIL`/`MAIL_FROM` as consumed) and `UNSUBSCRIBE_SECRET`; verify
  provider account, verified domain, suppression, consent and scheduler
  authentication before separately approving external delivery.
- AI: `OPENAI_API_KEY`, `QUOTEXBERT_AI_ENABLED`,
  `AI_GLOBAL_DAILY_REQUEST_LIMIT`; individual gates and metering below apply.
  Confirm provider account, model availability, limits, privacy and spending
  approval. Free navigation/manual actions must not invoke a model.
- Analytics are optional and require privacy/consent review: current source
  references `NEXT_PUBLIC_GA_MEASUREMENT_ID`/`NEXT_PUBLIC_GA4_ID`,
  `NEXT_PUBLIC_GTM_ID`, `NEXT_PUBLIC_CLARITY_ID` and PostHog settings. Do not
  assume events imply revenue. Firebase-related public settings exist; verify
  whether any selected journey actually needs Firebase before configuring it.
- Preview-only write gates, including `QUOTEXBERT_PREVIEW_ISOLATED`, are for
  genuinely isolated preview databases/services, not an authorization to write
  to production. `*_DATABASE_READY` and `*_RATE_LIMIT_READY` flags assert
  operator-verified readiness; they do not create schema or rate limiting.

## Feature-by-feature launch inventory

Each entry inherits the shared configuration and release controls. “None
identified” means no additional feature-specific migration was established by
this review; baseline compatibility must still be verified. “Approval” refers
to owner approval in addition to the per-migration rule above.

### Public website, identity, profiles and accessibility

- **Implemented:** Homepage, navigation, homeowner/contractor registration,
  Clerk-backed login, roles, profiles, contractor discovery and responsive
  website/PWA foundation.
- **Incomplete / disabled:** Real sign-in, signup, OAuth redirects, role
  transitions, account recovery and full account deletion are not accepted
  end-to-end. Deletion webhook deactivates the account and can queue
  property-document erasure; it is not complete account-wide deletion.
  Disability access, mobile layouts and image rights require final review.
- **Environment / database / accounts:** Shared core/Clerk and applicable
  storage settings; existing baseline schema, no extra migration identified
  for basic navigation. Clerk production domain, webhook signing and authorized
  redirect settings must match the deployed site.
- **Work / production tests:** Test registration, both roles, login/logout,
  session expiry, permissions, profile changes, desktop/mobile navigation,
  keyboard/screen-reader access and privacy. Design verified deletion,
  retention, subscriptions and retry/confirmation handling before claiming
  deletion compliance.
- **Approval:** Release and any retention/deletion policy or production test
  accounts; separate approval for schema and any external communication.

### Photo estimates, visualization and saved projects

- **Implemented:** Existing photo upload, estimator, visualizer, saved
  estimates/projects and assistant handoffs; image optimization is reused.
- **Incomplete / disabled:** Provider/model use, costs, upload and iOS behavior
  require end-to-end verification. Direct photo handoff and cross-device
  assistant history are incomplete. Existing evidence originals are preserved;
  not every image source has responsive variants.
- **Environment / database / accounts:** Shared AI and private storage;
  `ASTRA_ESTIMATOR_ENABLED` and `LEGACY_HOMEOWNER_AI_ESTIMATOR_ENABLED` apply
  to their respective estimator paths; inspect their actual defaults.
  Baseline schema and any selected saved-project proposals must be checked.
  Provider account and Blob permissions must be verified.
- **Work / production tests:** In approved preview, test valid/invalid uploads,
  supported devices, estimator accuracy/disclaimers, image failure/retry,
  credit/cost behavior, visualization results, ownership and save/reopen.
  Verify no invented amounts or unapproved spending.
- **Approval:** Paid provider usage, pricing, storage cost and any production
  activation; manual browsing and project work remain free.

### Jobs, leads, quotes, messaging and reviews

- **Implemented:** Homeowner job posting, contractor job board/access,
  participant-scoped messages, manual quote creation/sending/comparison,
  acceptance, assigned-job completion and existing review eligibility.
- **Incomplete / disabled:** Historical authenticated `/api/quotes` HTTP 500
  and manual-quote authentication failure remain undiagnosed; anonymous 401s
  observed in the older restoration review do not resolve them. Full real
  multi-contractor journey, image attachments and review authorization remain
  unverified. The old unmetered instant quote generator intentionally returns
  410; use the existing manual or explicitly credit-approved draft path.
- **Environment / database / accounts:** Shared core, Clerk and storage;
  `MARKETPLACE_TEST_HOMEOWNER_USER_ID` and
  `MARKETPLACE_TEST_CONTRACTOR_USER_ID` are a paired isolation mechanism,
  not ordinary production test data. `CONVERSATION_IMAGES_ENABLED`,
  `CONVERSATION_IMAGES_LIVE_APPROVED` and preview gate apply to gated
  attachments. No new base quote migration identified; verify existing
  schema and participant records. Paid lead prerequisites are below.
- **Work / production tests:** Use redacted runtime logs and approved isolated
  homeowner plus multiple contractor identities. Reproduce/fix quote GET/POST
  and auth failures, test create/view/send/compare/accept, inbox isolation,
  attachments, completion and eligible/ineligible reviews. Do not send real
  messages or create visible jobs without authorization.
- **Approval:** Production test identities/data, messaging and any paid lead
  access require explicit authorization; do not bypass lead entitlement.

### Appointments and private customer confirmation

- **Implemented:** Marketplace appointment requests, confirmation,
  conflict checking and calendar download; gated private-customer calendar and
  manually shared expiring confirmation links.
- **Incomplete / disabled:** Public link rate limiting is an operator
  prerequisite, not supplied by a readiness flag. Real PostgreSQL locking,
  secret lifecycle, privacy and notification delivery are unverified;
  private links prove possession, not customer identity.
- **Environment / database / accounts:** `JOB_APPOINTMENTS_ENABLED`,
  `JOB_APPOINTMENTS_DATABASE_READY`, CRM gates,
  `CONTRACTOR_CUSTOMER_APPOINTMENTS_ENABLED`,
  `CONTRACTOR_CUSTOMER_CONFIRMATION_ENABLED`,
  `CONTRACTOR_CUSTOMER_CONFIRMATION_DATABASE_READY`,
  `CONTRACTOR_CUSTOMER_CONFIRMATION_RATE_LIMIT_READY`,
  `CONTRACTOR_CUSTOMER_CONFIRMATION_SECRET`; optional
  `CONTRACTOR_CUSTOMER_CONFIRMATION_NOTIFICATIONS_ENABLED`.
  Review Prisma `20261206190000_add_job_appointments` and
  `contractor-customer-appointments.sql`;
  `contractor-customer-appointment-confirmation-upgrade.sql` may be needed
  for an older isolated table, not automatically for every DB.
  No external calendar provider is connected.
- **Work / production tests:** Test ownership, conflicts/concurrency, time
  zones, link expiry, changes, revocation, secret rotation, rate limits and
  calendar download. Keep external notifications off pending approval.
- **Approval:** Schema, secret deployment, feature activation and any
  customer communications.

### Virtual Office: CRM, inquiries and follow-ups

- **Implemented:** Free private CRM, customer notes/status, manually shared
  one-use inquiry links, consent recording, follow-up queues and optional
  contractor-only in-app reminders.
- **Incomplete / disabled:** These features are default-off in code; actual
  production flags are unverified. Inquiry identity verification, distributed
  public rate limiting, link retention and real transaction/concurrency
  acceptance are incomplete; no automatic customer message is implied.
- **Environment / database / accounts:** `CONTRACTOR_CRM_ENABLED`,
  `CONTRACTOR_CRM_DATABASE_READY`; preview isolation and
  `CONTRACTOR_CRM_PREVIEW_ENABLED`; corresponding
  `CONTRACTOR_CUSTOMER_NOTES_*`, `CONTRACTOR_CUSTOMER_INQUIRIES_*`,
  `CONTRACTOR_CUSTOMER_FOLLOWUP_REMINDERS_*` and
  `CONTRACTOR_QUOTE_FOLLOWUPS_*` / `CONTRACTOR_QUOTE_FOLLOWUP_REMINDERS_*`
  enabled/database-ready flags; inquiry consent and rate-limit readiness;
  optional `CONTRACTOR_CUSTOMER_INQUIRY_NOTIFICATIONS_ENABLED`.
  Review `contractor-customers.sql`, `contractor-customer-notes.sql`,
  `contractor-customer-inquiry-links.sql`,
  `contractor-customer-inquiry-consent-upgrade.sql`,
  `contractor-customer-follow-up-reminders-upgrade.sql`,
  `contractor-quote-follow-ups.sql` and
  `contractor-quote-follow-up-reminders-upgrade.sql`. Upgrades are conditional
  on the actual earlier schema. No new provider is required for manual CRM;
  email/cron configuration applies only to selected delivery.
- **Work / production tests:** Verify contractor ownership, privacy, expiry,
  duplicate/replay protection, consent evidence, pagination, follow-up
  deduplication and disabled states. Test actual distributed limits and
  PostgreSQL behavior before any public link.
- **Approval:** Exact schema, retention, link activation and any notifications
  or external delivery. Manual office use must not require AI credits or a
  subscription.

### Projects, milestones, changes and completion

- **Implemented:** Existing Saved Projects, assigned-job timeline, gated
  private customer projects and appointments, shared milestones, customer
  milestone confirmation, change-order history and private completion/
  deficiency responses with manually shared expiring one-use links. Approved
  project values are not automatically treated as received revenue.
- **Incomplete / disabled:** Feature/schema gates remain default off; actual
  production state is unverified. Bearer links do not establish identity,
  authorize payment or automatically send messages; private completion does
  not grant marketplace review eligibility. Distributed limits, link-script
  exposure, real database races and customer acceptance remain to be tested.
- **Environment / database / accounts:** CRM/project gates;
  `SAVED_PROJECT_MILESTONES_ENABLED` / `_DATABASE_READY`,
  `JOB_PROJECT_TIMELINE_LINK_ENABLED`,
  `SHARED_PROJECT_MILESTONES_ENABLED` / `_DATABASE_READY`,
  `CONTRACTOR_CUSTOMER_PROJECT_MILESTONES_ENABLED`,
  `CONTRACTOR_CUSTOMER_PROJECT_APPOINTMENTS_ENABLED` / `_DATABASE_READY`,
  `JOB_CHANGE_ORDERS_ENABLED` / `_DATABASE_READY`, plus each
  `CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_*`,
  `CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_*` and
  `CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_*` enablement, database,
  rate-limit and fresh UUIDv4 link-epoch setting. Rotate each epoch on
  reactivation. Review `contractor-private-saved-projects.sql`,
  `contractor-private-project-appointments.sql`,
  `saved-project-milestones.sql`, `saved-project-milestone-shares.sql`,
  `contractor-private-milestone-confirmations.sql`, `job-change-orders.sql`
  before `private-project-job-change-orders.sql`, and
  `contractor-private-project-completions.sql`. No external provider is
  required for manual link sharing.
- **Work / production tests:** Test participant isolation, edits invalidating
  consent, link revocation/expiry/single use, duplicates, concurrent responses,
  epoch rotation, deficiencies, history, completion dates and no payment or
  AI side effects. Establish distributed rate limiting before readiness flags.
- **Approval:** Each selected schema, privacy/rate-limit design and feature
  activation; no automatic communications without separate approval.

### Expenses, receipts, profitability and pricing

- **Implemented:** Free manual job/private-project finance entries,
  planned-versus-actual costs, recorded revenue, estimated profitability,
  manual labour calculator, contractor material prices and optional receipt
  suggestions. AI-assisted receipt or estimate outputs require review.
- **Incomplete / disabled:** Financial results are only as complete as the
  manually recorded data and are not tax accounting. Receipt storage,
  reconciliation, erasure, AI results and material catalog are gated and
  production-unverified. OCR capability varies by device; old blob inventory
  and tombstone retention require policy.
- **Environment / database / accounts:** `CONTRACTOR_FINANCES_ENABLED` /
  `_DATABASE_READY`, `CONTRACTOR_FINANCE_QUOTES_ENABLED` / `_DATABASE_READY`,
  `CONTRACTOR_CUSTOMER_PROJECT_FINANCES_ENABLED` / `_DATABASE_READY`,
  `CONTRACTOR_RECEIPTS_ENABLED`, `CONTRACTOR_RECEIPT_REGISTRY_DATABASE_READY`,
  `CONTRACTOR_RECEIPT_RECONCILIATION_ENABLED`,
  `CONTRACTOR_RECEIPT_REMOVAL_ENABLED`, private project receipt/retention
  gates, `CONTRACTOR_AUTOPILOT_MATERIAL_RATES_ENABLED` /
  `_DATABASE_READY`; AI receipt flags, limits and credit gates only for AI.
  Review `contractor-job-financial-entries.sql`,
  `contractor-job-finance-quotes.sql`,
  `contractor-private-project-finances.sql`,
  `contractor-private-project-receipts.sql`,
  `contractor-receipt-object-registry.sql`,
  `contractor-receipt-ai-results.sql` and
  `contractor-autopilot-material-rates.sql`, in dependency order. Private
  Blob setup and verified cleanup are required for uploaded receipts.
- **Work / production tests:** Verify expense/revenue separation, edited quotes,
  tax/rounding, private ownership, no-credit manual paths, actual object
  recovery, late uploads, deletion/retry/retention and AI maximum-cost consent.
- **Approval:** Schema, storage and retention, any paid AI and controlled
  activation; no new prices are approved.

### Unified QuoteXbert AI assistant and AutoPilot

- **Implemented:** One existing assistant provides free role-aware navigation,
  project/quote guidance and reviewed draft handoffs. Existing AutoPilot has
  settings, human takeover, service cities, labour/material pricing, task
  approvals and private preliminary drafts.
- **Incomplete / disabled:** AutoPilot and related gates are default off;
  live state is unverified. Service-city matching is not a verified radius.
  Cross-device history/direct photo transfer and real provider/transaction
  validation remain incomplete. Contractor approval and spending caps are
  prerequisites, not evidence that automatic messages are approved.
- **Environment / database / accounts:** Shared AI and credit settings;
  `CONTRACTOR_AUTOPILOT_ENABLED` / `_DATABASE_READY`,
  `CONTRACTOR_AUTOPILOT_DRAFTS_DATABASE_READY`,
  `CONTRACTOR_AI_TASK_APPROVALS_ENABLED` / `_DATABASE_READY`,
  `CONTRACTOR_AUTOPILOT_ESTIMATE_QUEUE_ENABLED`,
  `CONTRACTOR_AUTOPILOT_ECONOMICAL_MODEL_ENABLED`, and corresponding
  conversation-pause/service-area/material-rate flags. Prisma migrations
  `20261207160000_add_contractor_autopilot`,
  `20261207170000_add_autopilot_settings_revision`,
  `20261207180000_track_autopilot_usage_stats`,
  `20261207200000_add_contractor_ai_task_approvals` and
  `20261207220000_add_contractor_autopilot_drafts`, as applicable, plus
  `contractor-autopilot-conversation-pauses.sql`,
  `contractor-autopilot-service-areas.sql` and material-rate proposal.
  Verify provider account and per-model rates/limits.
- **Work / production tests:** Test both roles' navigation without model calls,
  photo context, explicit credit estimates and consent, approval/decline,
  stale settings, takeover races, bounded costs, uncertain settlement and
  human review before sharing. Disable global AutoPilot before disabling its
  pause or service-area gates: otherwise legacy behavior may ignore those
  stored protections.
- **Approval:** Each schema, paid AI budgets/models, automation scope and
  any customer-facing response or communication.

### AI credits, lead credits, subscriptions and revenue administration

- **Implemented:** Separate AI and lead wallets/ledgers, balances/history,
  reservations, settlement/release and idempotency, purchase/webhook
  groundwork, lead unlock/refund review, and Revenue Management Centre with
  illustrative cost scenarios. Existing Stripe integration is reused.
- **Incomplete / disabled:** New purchases, top-ups, fallback, grants,
  adjustments and trials are gated; effective live state is unverified.
  Complimentary credits require verified business uniqueness and legacy trial
  reconciliation. Actual CAD revenue, fees/refunds/disputes and margins are
  not reconciled; scenario rates are not invoices. Pricing writes are locked.
  Credit package prices and trial terms have not been approved.
- **Environment / database / accounts:** `STRIPE_SECRET_KEY`,
  `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, existing
  Stripe product/price settings as applicable; `LEAD_CREDITS_ENABLED` /
  `_DATABASE_READY`, `LEAD_CREDIT_REFUNDS_ENABLED` / `_DATABASE_READY`,
  `AI_PREPAID_CREDITS_ENABLED` / `_DATABASE_READY`,
  `CONTRACTOR_AI_CREDIT_SPENDING_ENABLED` / `_DATABASE_READY`,
  `UNIVERSAL_CREDITS_ENABLED` / `_DATABASE_READY`,
  `UNIVERSAL_CREDIT_PURCHASES_ENABLED` / `_DATABASE_READY`,
  `UNIVERSAL_AI_CREDIT_FALLBACK_ENABLED` / `_DATABASE_READY`,
  `UNIVERSAL_LEAD_CREDIT_REFUNDS_ENABLED` / `_DATABASE_READY`,
  `CONTRACTOR_TRIALS_ENABLED` / `_DATABASE_READY`,
  `CONTRACTOR_MONTHLY_CREDIT_TOPUPS_ENABLED` / `_DATABASE_READY` /
  `_TAX_READY`, `SUBSCRIPTION_CREDIT_GRANTS_ENABLED` / `_DATABASE_READY`,
  `STRIPE_CREDIT_REVERSAL_REVIEW_ENABLED` / `_DATABASE_READY`,
  `ADMIN_CREDIT_ADJUSTMENTS_ENABLED`. Meter needs
  `AI_PREPAID_METER_MODEL`, optional `AI_PREPAID_ALTERNATE_METER_MODEL`,
  `AI_PREPAID_DAILY_CREDIT_LIMIT`, `AI_PREPAID_MONTHLY_CREDIT_LIMIT`,
  `AI_PREPAID_MAX_INPUT_TOKENS`, and input, cached-input and output credit
  and USD-microdollar rates for each configured `AI_PREPAID` /
  `AI_PREPAID_ALTERNATE` prefix, as defined in `lib/ai-credit-meter.ts`.
  Confirm actual Stripe account, test/live mode, webhook, tax and approved
  product configuration; never put secrets in public variables.
- **Schema / work / production tests:** Review the exact ledger, source,
  universal wallet/allocation, refund, trial, alerts and top-up migrations
  in the migration inventory below and
  [revenue approval review](docs/REVENUE-ACTIVATION-APPROVAL.md). The universal
  split intentionally aborts on old wallet activity/balance; do not bypass it.
  In isolated Stripe test mode and real isolated PostgreSQL, verify legacy
  subscriber entitlements, checkout, webhook signature/retries, one-time
  grants, concurrent spend, failure/refund/dispute handling, reversals,
  cancellation, taxes, attribution, credit separation and manual-free paths.
- **Approval:** Exact CAD prices and packages, tax/terms, trial eligibility,
  refund/reconciliation policy, schema, billing, provider spending and each
  production cohort. No new billing or paid automation is approved.

### Inspiration Feed and image moderation

- **Implemented:** Single-image feed, before/after composites, homeowner and
  contractor posts, likes/comments/saves/shares, filters, moderation, approved
  affiliate links and estimator/visualizer/job calls to action. Curated draft
  and approved-post scheduled workers exist. Comment creation is restricted
  server-side to active homeowner accounts without any contractor profile;
  switching an existing contractor account to homeowner does not bypass this.
  Contractors can read comments and continue to post eligible project images,
  like, save and share. Feed creator links now lead only to Feed creator pages,
  rather than contact-bearing contractor profiles. Public Feed and metadata
  responses screen legacy text, comments and affiliate product fields. New
  portfolio submissions are copied into private storage before image review.
  Approval and restoration require explicit human checks for contact details,
  business advertising, QR codes, private information and image rights.
  Scheduled publication and public image access require the recorded new review.
- **Incomplete / disabled:** Feed, database readiness, scheduled publishing
  and draft automation are gated; actual deployment values need verification.
  Paid content generation and threaded replies are not implemented. Automated
  text screening is heuristic and cannot guarantee detection of all contact
  details or private information; image review is manual, not automated.
  Review legacy content and staff ongoing moderation before enabling the Feed.
  Posts without the new review remain hidden, including previously approved
  scheduled posts. Re-review private-image posts before restoring or publishing;
  URL-only portfolio posts must be resubmitted as privately stored images and
  reviewed. Do not assume cancelling and restoring a scheduled post preserves
  its original schedule. The
  existing public contractor directory/profile pages can display contact
  details independently; Feed-only links do not establish site-wide protection
  against off-platform contact, independently shared public portfolio URLs or
  separate-account misuse.
- **Environment / database / accounts:** `INSPIRATION_FEED_ENABLED`,
  `INSPIRATION_DATABASE_READY`, `INSPIRATION_PREVIEW_WRITES_ENABLED`,
  `INSPIRATION_DRAFT_AUTOMATION_ENABLED` /
  `INSPIRATION_DRAFT_AUTOMATION_LIVE_APPROVED`,
  `INSPIRATION_SCHEDULED_PUBLISHING_ENABLED` /
  `INSPIRATION_SCHEDULED_PUBLISHING_LIVE_APPROVED`, optional
  `INSPIRATION_CONFIGURED_DRAFT_SCHEDULE_ENABLED`, `CRON_SECRET`, isolated
  preview and private Blob configuration. The public Feed requires both
  `INSPIRATION_FEED_ENABLED=true` and `INSPIRATION_DATABASE_READY=true`;
  preview writes additionally require `QUOTEXBERT_PREVIEW_ISOLATED=true` and
  `INSPIRATION_PREVIEW_WRITES_ENABLED=true`. Keep these off until approved.
  Feed tables are not created by a migration on this branch, but the approved
  standalone Feed SQL was applied in production as documented above. The
  preserved #31 candidate `20261203200000_add_inspiration_feed_and_catalog` creates 12 Feed,
  catalogue, article-link and bundle tables and references existing `users`,
  `portfolio_items` and `seo_articles`. Basic Feed queries also select
  catalogue links and counts, even when no products exist. The candidate's
  earlier SEO controls and content-proposal migrations are part of that
  historical sequence, but have not been established as intrinsic prerequisites
  for manual Feed; curated automation uses SEO settings separately. Their
  schema differs from current proposals: do not apply or merge them wholesale.
  Reconcile the applied standalone DDL with future Prisma migration history.
  Verify private Blob credentials/store,
  moderation staffing and image licences; scheduled publishing and paid
  generation remain independently disabled.
- **Work / production tests:** Test both roles, image upload/compression and
  responsive display, all interactions, contractor role-switch/direct-request
  denial, reports/blocks, contact bypass, private media, rights and scheduler
  deduplication in isolated storage/DB. Review public directory/profile
  contact exposure and define any required marketplace-wide policy separately.
  Focused local tests cover redaction, role permissions, the review gate and
  legacy records; the PostgreSQL test uses fictional data and mocked storage.
  Actual Blob copying, moderator review and production journeys remain untested.
- **Approval:** Exact schema, storage, Feed exposure, editorial workflow and
  scheduled publication each require approval.

### SEO blogs and Amazon affiliates

- **Implemented:** Local renovation topics, cost guides, metadata, canonical
  URLs, sitemap, editorial review, article scheduling, duplicate checks,
  manual image crediting and estimate/job links. Existing approved Amazon.ca
  catalogue supports blog/Feed/visualizer recommendations, disclosure and
  outbound click events; supplied reports can be reviewed locally.
- **Incomplete / disabled:** Paid draft generation and automatic publishing
  stay gated; deployed state is unverified. Topic editing/Search Console
  opportunities, automatic image selection, approved product media and durable
  actual commission reconciliation remain incomplete. Creators API remains
  disabled; click events are not sales or revenue. Do not invent prices,
  availability, reviews or commissions.
- **Environment / database / accounts:** `SEO_DRAFT_AUTOMATION_ENABLED`,
  `SEO_DRAFT_BUDGET_APPROVED`, `SEO_PUBLISHING_SCHEMA_READY`,
  `SEO_DRAFT_OPENAI_API_KEY`, `AI_GLOBAL_DAILY_REQUEST_LIMIT`,
  `SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS`,
  `SEO_DRAFT_CONTEXT_WINDOW_TOKENS`,
  `SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION`,
  `SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION`,
  `SEO_DRAFT_AUTOMATION_LIVE_APPROVED`,
  `SEO_DRAFT_AUTOMATION_PREVIEW_ENABLED`,
  `SEO_SCHEDULED_PUBLISHING_ENABLED` /
  `SEO_SCHEDULED_PUBLISHING_LIVE_APPROVED`,
  `SEO_SCHEDULED_PUBLISHING_PREVIEW_ENABLED`,
  `QUOTEXBERT_PREVIEW_ISOLATED` and `CRON_SECRET`. Recommendations also
  depend on Feed gates and approved tagged Amazon.ca links.
  `AMAZON_CREATORS_CLIENT_ID` and
  `AMAZON_CREATORS_CLIENT_SECRET` are relevant only if an eligible official
  integration is separately approved. Verify Associates account, tracking
  tag, product permissions, disclosures and provider budget.
- **Schema / work / production tests:** Verify baseline
  `20261104130000_add_seo_article_workflow`; review
  `seo-publishing-schema.sql`, `seo-content-update-proposals.sql`,
  `amazon-associates-settings.sql` and the Feed candidate dependencies for
  the selected workflows. Test metadata, sitemap, duplicates, approval,
  schedule races, budget exhaustion/uncertain reservations, disclosures,
  tracked outbound URLs and report provenance with isolated data.
- **Approval:** Exact schema, Amazon account/API setup and imagery, paid AI
  budget, content/publication automation and activation separately.

### Administrator, security, notifications and operations

- **Implemented:** Admin dashboard, editorial/moderation tools, revenue
  visibility, existing in-app/email notification infrastructure and cron
  authentication. Development commit `5c66ba11` scopes notification list,
  mark-read and mark-all-read to the authenticated user and disables caching
  on the list response; it is not proof the fix is deployed.
- **Incomplete / disabled:** Verify admin identities, permissions and
  auditability in production; some revenue data is unreconciled and pricing
  writes remain locked. New gated notification modes and cron jobs are not
  independently verified live. Browser push is not the iOS push system.
- **Environment / database / accounts:** Shared admin, email, cron,
  notification and storage dependencies. Selected admin, credit, SEO and Feed
  schemas/flags are listed in their feature entries; no blanket migration is
  authorized. Verify Vercel scheduler, email provider, alerts and access roles.
  The current `vercel.json` registers four operational and four content cron
  routes; registration alone does not mean a gated task is enabled.
- **Work / production tests:** Test unauthenticated/foreign-owner notification
  list and mutations, no-store responses, admin authorization, cron missing/
  invalid secret, preference handling, suppression, logging without secrets,
  scheduler execution and mobile privacy. Review polling, CPU, CORS/cache,
  storage access, permission boundaries and rollback.
- **Approval:** Production configuration, customer notifications, cron
  activation and any financial/admin mutation policies.

### Voice receptionist — paused, not a callable service

- **Implemented:** Admin-only offline/preview preparation, synthetic-call
  consent/cost sandbox, disconnected Twilio signature/media gateway and
  OpenAI Realtime adapter, preview reservation/storage helpers and optional
  separately gated browser dictation/read-aloud using the existing assistant.
- **Incomplete / disabled:** No running 24/7 service, live telephone number,
  authenticated account handoff, completed live callback/summary/notification
  flow, automatic retention, verified provider hang-up or hard spend ceiling.
  Preview flags reject production. Unsettled reservations remain held;
  configured budgets are not proven caps on provider charges.
- **Environment / database / accounts:** Preview-only
  `VOICE_RECEPTIONIST_GATEWAY_PREVIEW_ENABLED`,
  `VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY`,
  `VOICE_RECEPTIONIST_PREVIEW_REALTIME_ENABLED`,
  `VOICE_RECEPTIONIST_REALTIME_MODEL`,
  `VOICE_RECEPTIONIST_CALL_HASH_KEY`, `OPENAI_API_KEY`, and optional
  `NEXT_PUBLIC_ASSISTANT_BROWSER_VOICE_ENABLED`. Prisma
  `20261212090000_add_voice_receptionist_admin` is prepared, not verified
  applied; preview tests need an isolated database. Provider selection,
  Canadian availability, privacy/consent and actual pricing need renewed
  review; no telephone account or number is approved.
- **Work / production tests:** Complete secure signed gateway, replay and
  lifecycle, actual provider compatibility and hang-up, accounting and
  reconciliation, human escalation, consent, data retention and action
  authorization; test using approved fictional/controlled calls and real
  isolated PostgreSQL before considering activation.
- **Approval:** Separate provider, number, spending, privacy, schema,
  communications and production activation decisions. Keep paused until then.

### iOS application

- **Implemented:** One existing Capacitor iOS project with role-aware website
  navigation, camera/photo descriptions, push delegate groundwork, bundled
  connection error, limited exact-path deep links and iOS privacy guidance.
- **Incomplete / disabled:** Current `server.url` loads the public site, not
  this development branch, and Capacitor documents it for live reload, not
  production. It is not a verified App Store architecture. Native auth,
  account deletion, APNs/token storage/sender, associated domains, production
  universal links, payment-policy compliance and real iOS testing remain
  incomplete. No device push registration or delivery is enabled.
- **Environment / database / accounts:** Reuse shared website/Clerk settings;
  no iOS-specific database migration is established for the foundation.
  Apple developer team/signing, bundle ID, associated-domain AASA, APNs and
  provider credentials require separate authorized setup. Review App Store
  4.2, 5.1.1, 4.8, 1.2 and applicable 3.1 payment rules for AI, lead
  subscriptions and physical services separately.
- **Work / production tests:** Implement and verify a supported shipping
  architecture and complete deletion/retention and purchase policy. On a
  Mac or approved macOS cloud host, clone the branch, use `npm ci`,
  `npx cap sync ios`, `npx cap open ios`; build with Xcode, test both roles,
  Clerk/OAuth, camera/photos, permissions, offline errors, cold/warm links,
  real APNs, privacy and all purchase paths on simulator and physical device.
  See [handoff Mac steps](docs/DEVELOPMENT-HANDOFF.md#ios-application-foundation).
- **Approval:** Apple account/signing, paid services, privacy policies, schema,
  payment changes, distribution and submission. No enrollment or submission
  is authorized by this checklist.

### Renovation Passport and advanced properties — deferred

- **Implemented:** Existing owner-controlled properties, history, project
  linking, private files and partial owner-only JSON summary export are
  prepared behind gates; existing marketplace completion dates can appear in
  explicitly linked property history.
- **Incomplete / disabled:** Further Passport and advanced multiple-property
  expansion is **deferred, not cancelled**. Owner-consented private contractor
  completion transfer and complete portable export are not implemented;
  bearer links do not verify homeowner identity. Files are metadata-only in
  the partial export; it is not a backup.
- **Environment / database / accounts:** `HOMEOWNER_PROPERTIES_*`,
  `HOMEOWNER_PROPERTY_RECORDS_*`, cost-basis/project-link/document gates,
  `HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_ENABLED`,
  `HOMEOWNER_PROPERTY_EXPORT_ENABLED`, `JOB_PROGRESS_PHOTOS_*` and
  `JOB_PROGRESS_PHOTO_CONTRACTOR_UPLOADS_ENABLED`, plus private storage and
  Clerk webhook settings. Review `homeowner-properties.sql`,
  `homeowner-property-records.sql`,
  `homeowner-property-record-cost-basis.sql`,
  `homeowner-property-record-projects.sql`,
  `homeowner-property-documents.sql` and
  `job-progress-photo-shares.sql` only if a future activation is approved.
- **Work / production tests:** Preserve existing code; do not expand now.
  Before any later activation verify owner consent/isolation, storage,
  cleanup/retention and deletion retries, exported shapes and real database
  races. Database-ready cleanup flags may need to stay on while records exist;
  do not turn them off blindly.
- **Approval:** Separate owner decision to resume, exact schema, private
  storage/retention and activation.

## Exact conditional gate names

These are configuration **names**, not instructions to enable them. Apply
only the subset for the selected feature after evaluating the corresponding
code, baseline readiness and approval. Preview-only flags are not production
approvals. See the individual entries for prerequisite secrets and providers.

- CRM and inquiries: `CONTRACTOR_CRM_ENABLED`,
  `CONTRACTOR_CRM_DATABASE_READY`, `CONTRACTOR_CRM_PREVIEW_ENABLED`,
  `CONTRACTOR_CUSTOMER_NOTES_ENABLED`,
  `CONTRACTOR_CUSTOMER_NOTES_DATABASE_READY`,
  `CONTRACTOR_CUSTOMER_INQUIRIES_ENABLED`,
  `CONTRACTOR_CUSTOMER_INQUIRIES_DATABASE_READY`,
  `CONTRACTOR_CUSTOMER_INQUIRIES_CONSENT_DATABASE_READY`,
  `CONTRACTOR_CUSTOMER_INQUIRIES_RATE_LIMIT_READY`,
  `CONTRACTOR_CUSTOMER_INQUIRY_NOTIFICATIONS_ENABLED`,
  `CONTRACTOR_CUSTOMER_FOLLOWUP_REMINDERS_ENABLED`,
  `CONTRACTOR_CUSTOMER_FOLLOWUP_REMINDERS_DATABASE_READY`,
  `CONTRACTOR_QUOTE_FOLLOWUPS_ENABLED`,
  `CONTRACTOR_QUOTE_FOLLOWUPS_DATABASE_READY`,
  `CONTRACTOR_QUOTE_FOLLOWUP_REMINDERS_ENABLED` and
  `CONTRACTOR_QUOTE_FOLLOWUP_REMINDERS_DATABASE_READY`.
- Project links: `CONTRACTOR_CUSTOMER_PROJECTS_ENABLED`,
  `CONTRACTOR_CUSTOMER_PROJECTS_DATABASE_READY`,
  `CONTRACTOR_CUSTOMER_PROJECT_APPOINTMENTS_ENABLED`,
  `CONTRACTOR_CUSTOMER_PROJECT_APPOINTMENTS_DATABASE_READY`,
  `CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_ENABLED`,
  `CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_DATABASE_READY`,
  `CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_RATE_LIMIT_READY`,
  `CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_LINK_EPOCH`,
  `CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_ENABLED`,
  `CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_DATABASE_READY`,
  `CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_RATE_LIMIT_READY`,
  `CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_LINK_EPOCH`,
  `CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_ENABLED`,
  `CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_DATABASE_READY`,
  `CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_RATE_LIMIT_READY` and
  `CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_LINK_EPOCH`.
- Finance and AI receipts: `CONTRACTOR_FINANCES_ENABLED`,
  `CONTRACTOR_FINANCES_DATABASE_READY`, `CONTRACTOR_FINANCES_PREVIEW_ENABLED`,
  `CONTRACTOR_FINANCE_QUOTES_ENABLED`,
  `CONTRACTOR_FINANCE_QUOTES_DATABASE_READY`,
  `CONTRACTOR_CUSTOMER_PROJECT_FINANCES_ENABLED`,
  `CONTRACTOR_CUSTOMER_PROJECT_FINANCES_DATABASE_READY`,
  `CONTRACTOR_CUSTOMER_PROJECT_RECEIPTS_ENABLED`,
  `CONTRACTOR_CUSTOMER_PROJECT_RECEIPTS_RETENTION_READY`,
  `CONTRACTOR_RECEIPTS_ENABLED`, `CONTRACTOR_RECEIPT_REGISTRY_DATABASE_READY`,
  `CONTRACTOR_RECEIPT_RECONCILIATION_ENABLED`,
  `CONTRACTOR_RECEIPT_RECONCILIATION_PREVIEW_ENABLED`,
  `CONTRACTOR_RECEIPT_REMOVAL_ENABLED`, `CONTRACTOR_RECEIPT_AI_ENABLED`,
  `CONTRACTOR_RECEIPT_AI_MAX_INPUT_TOKENS`,
  `CONTRACTOR_RECEIPT_AI_RESULT_DATABASE_READY` and
  `CONTRACTOR_RECEIPT_AI_RESULT_CLEANUP_READY`.
- AutoPilot controls: `CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_ENABLED`,
  `CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_DATABASE_READY`,
  `CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_PREVIEW_ENABLED`,
  `CONTRACTOR_AUTOPILOT_SERVICE_AREAS_ENABLED`,
  `CONTRACTOR_AUTOPILOT_SERVICE_AREAS_DATABASE_READY`,
  `CONTRACTOR_AUTOPILOT_SERVICE_AREAS_PREVIEW_ENABLED`,
  `CONTRACTOR_AUTOPILOT_MATERIAL_RATES_ENABLED` and
  `CONTRACTOR_AUTOPILOT_MATERIAL_RATES_DATABASE_READY`; the parent AutoPilot,
  AI spending and task-approval gates are listed in their feature entries.
- Credit administration: `AI_CREDIT_BALANCE_ALERTS_ENABLED`,
  `AI_CREDIT_BALANCE_ALERTS_DATABASE_READY`,
  `AI_PREPAID_LOW_BALANCE_THRESHOLD`,
  `CONTRACTOR_AI_CREDIT_RECONCILIATION_ENABLED`,
  `CONTRACTOR_AI_CREDIT_RECONCILIATION_PREVIEW_ENABLED`,
  `PROPOSED_SUBSCRIPTIONS_ENABLED` and
  `PROPOSED_SUBSCRIPTIONS_DATABASE_READY`, in addition to the ledger, Stripe,
  metering, trial and purchase names listed above.
- Deferred properties: `HOMEOWNER_PROPERTIES_ENABLED`,
  `HOMEOWNER_PROPERTIES_DATABASE_READY`, `HOMEOWNER_PROPERTY_RECORDS_ENABLED`,
  `HOMEOWNER_PROPERTY_RECORDS_DATABASE_READY`,
  `HOMEOWNER_PROPERTY_RECORD_COST_BASIS_ENABLED`,
  `HOMEOWNER_PROPERTY_RECORD_COST_BASIS_DATABASE_READY`,
  `HOMEOWNER_PROPERTY_RECORD_PROJECT_LINKS_ENABLED`,
  `HOMEOWNER_PROPERTY_RECORD_PROJECT_LINKS_DATABASE_READY`,
  `HOMEOWNER_PROPERTY_DOCUMENTS_ENABLED`,
  `HOMEOWNER_PROPERTY_DOCUMENTS_DATABASE_READY`,
  `HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_ENABLED`,
  `HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_PREVIEW_ENABLED`,
  `HOMEOWNER_PROPERTY_EXPORT_ENABLED`, `JOB_PROGRESS_PHOTOS_ENABLED`,
  `JOB_PROGRESS_PHOTOS_DATABASE_READY` and
  `JOB_PROGRESS_PHOTO_CONTRACTOR_UPLOADS_ENABLED`.

## Exact schema inventory and reconciliation

- [ ] Compare all 18 checked-in Prisma migration directories against the actual
  target, including `0_init` and `20261104130000_add_seo_article_workflow`.
  The other candidates are `20261206180000_add_contractor_credit_ledgers`,
  `20261206190000_add_job_appointments`,
  `20261207100000_add_credit_ledger_sources`,
  `20261207110000_add_universal_credit_wallet`,
  `20261207120000_split_universal_credit_allocations`,
  `20261207130000_add_lead_credit_refund_reviews`,
  `20261207140000_add_contractor_introductory_trials`,
  `20261207150000_support_universal_lead_credit_refunds`,
  `20261207160000_add_contractor_autopilot`,
  `20261207170000_add_autopilot_settings_revision`,
  `20261207180000_track_autopilot_usage_stats`,
  `20261207190000_add_ai_credit_balance_alerts`,
  `20261207200000_add_contractor_ai_task_approvals`,
  `20261207210000_add_contractor_monthly_credit_topups`,
  `20261207220000_add_contractor_autopilot_drafts` and
  `20261212090000_add_voice_receptionist_admin`. Presence does not establish
  applied or pending status in production.
- [ ] Reconcile the 35 review-only files in
  [`docs/proposals`](docs/proposals/) against the feature entries above.
  These are not automatically managed migrations; determine exact
  dependencies, overlap, upgrades and Prisma compatibility. Obtain owner
  approval for each selected production change after tested recovery.
- [ ] Preserve #32 AI HQ work without wholesale merge: original
  `20261204173000_ai_hq_consent_relay` references `"Lead"` whereas the current
  baseline maps `leads`; its original SQL failed locally. A corrected local
  candidate is not an approved migration. Consent, replay persistence,
  acknowledgement, audit, HQ consumer and privacy remain incomplete;
  relay/consent flags and `AI_HQ_RELAY_SHARED_SECRET` stay inactive pending a
  separately approved integration.

## Known issues and regression queue

- [ ] Diagnose authenticated `/api/quotes` 500 and manual quote authentication
  with redacted logs and authorized sessions; anonymous 401 and mocked tests
  are not proof of resolution. Check Clerk redirects and the deployed commit.
- [x] Integrate the restoration fix and verify request-time stats success and
  error behavior locally.
- [x] Regenerate Next route types in the clean build and pass the full
  TypeScript check with the corrected required GET request parameters.
- [x] Update the transaction-based multi-contractor source assertion and pass
  the separate job-acceptance recovery/isolation behavioral tests.
- [x] Update the retired quote-generator assertion and independently exercise
  its HTTP 410 handler. Preserve unrelated local marketplace test changes.
- [x] The older handoff's cron expected-route-list failure is no longer
  reproduced at this baseline: `scripts/cron-authorization.test.ts` passed
  both mocked checks on 2026-12-12. Keep it in the final regression suite;
  this does not verify deployed scheduler behavior.
- [x] Run focused notification ownership regression after integration.
- [ ] Verify the notification fix is in the deployed commit and recheck
  authorization and caching with two distinct accounts in an approved test.
- [ ] Reassess banner and Feed image commercial-use rights before publication.
  Keep the approved homepage banner artwork/ZIP private until each source
  photograph is cleared; use already-cleared public fallbacks meanwhile.
- [ ] Complete final website-wide functional, usability, mobile/visual,
  security/privacy and performance acceptance with a concise log of confirmed
  issues, fixes and remaining blockers. Keep approved tests isolated and avoid
  unexpected customer records, messages, costs and provider calls.

## Owner decisions before activation

- [ ] Approve the release candidate and rollback target after compatibility
  and backup verification; approve each exact production migration separately.
- [ ] Approve which existing manual features and cohorts to activate, with
  privacy/retention, storage and distributed rate-limit readiness.
- [ ] Approve actual CAD prices, tax, lead/AI credit separation, trial and
  abuse/refund policies, subscriber transitions, reconciliation and billing.
- [ ] Approve AI models, budgets, credit rates, data sharing and AutoPilot
  review/send policy; separately approve email and other external messaging.
- [ ] Approve editorial rights, Feed/SEO schedules, publishing and Amazon
  account permissions; do not infer revenue from clicks.
- [ ] Separately decide voice provider/cost/consent and iOS Apple account,
  architecture, privacy, payment and distribution. Passport expansion stays
  deferred unless the owner explicitly changes that decision.
