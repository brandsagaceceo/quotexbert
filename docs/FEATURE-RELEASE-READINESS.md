# Database-dependent release readiness

Production remains on `live`. Do not apply a production migration or enable a
feature from this checklist without identifying the actual database, checking
its complete migration history and schema, verifying a recovery point, and
obtaining approval for the exact change. Local rehearsal does not prove any of
those production facts.

## Master task list

- [x] Release the approved homepage, QX branding, homeowner identity and
  private-photo fixes, saved-project handoff, and Blog Studio review interface.
- [x] Verify Production branding commit `c725199` on desktop and mobile,
  including the QX favicon, social cards, homepage banners and navigation.
- [x] Resolve the 26 prior TypeScript diagnostics; the last typecheck had zero.
- [x] Create and stop a reusable isolated local PostgreSQL cluster; rehearse
  existing Feed SQL and test the core Blog budget ledger and Feed transactions.
- [x] Fix the stale homeowner authorization regression and Feed advisory-lock
  deserialization failure.
- [ ] Prove the current Production database identity, migration history, schema
  compatibility and usable recovery point; request approval for exact SQL.
- [ ] Verify Feed image uploads/display with isolated real Blob storage, then
  complete conversion, privacy and paid-lead end-to-end testing before
  separately approved activation.
- [ ] Finish Blog provider/model/pricing and billing reconciliation,
  generation-level duplicate and metadata testing; obtain spending approval.
- [ ] Reconcile PR #32 consent, relay, acknowledgement, audit and recovery
  against the current website; finish isolated testing and privacy review.
- [ ] Preserve PR #30 billing work; finalize approved pricing and isolated
  Stripe testing before any new billing activation.
- [ ] Review the recovery checkout's untracked diagnostics locally before any
  decision to share or commit them. They may contain sensitive data.

## Inspiration Feed

- The development workspace now adds a compact settings menu, remembered light/
  dark/system theme, searchable posts, and Feed-specific controls in the existing
  mobile navigation. These are code-only changes with no new schema migration;
  they are not in the Production `live` branch and do not enable either Feed
  feature flag.
- The existing `live` implementation already includes the single-image Feed,
  post/detail/creator/blocked pages, homeowner and contractor submissions,
  private Vercel Blob uploads, Sharp WebP normalization, portfolio-photo reuse,
  likes, saves, follows, comments, reports, blocking, admin image/content review,
  affiliate disclosures, and links to the estimator, job posting and
  visualizer. Extend these paths; do not rebuild them.
- Before-and-after posts use one composite image. Keep the full image visible
  in the Feed, post detail and moderation review so neither stage is cropped.
- Feed pages and APIs stay hidden unless both
  `INSPIRATION_FEED_ENABLED` and `INSPIRATION_DATABASE_READY` are true. Both
  variables were absent from the authenticated Production project environment
  listing. Blob-related environment variable names were present, but Production
  store association and write access were not verified. Do not expose values or
  create test uploads in Production.
- Safe submission hardening in `8bff225` rejects empty/oversized images
  before the extra buffer copy, requires an active contractor profile for
  submissions/portfolio reuse, and redirects unauthenticated reports to sign-in.
  Focused safety, submission, blocking, image-privacy and media tests passed,
  along with TypeScript. The Vercel Production deployment is Ready and assigned
  to `www.quotexbert.com`; the homepage loads, while `/feed` and
  `/api/inspiration/posts` return 404 with feature flags unset.
- PR #31 remains open against `main` and is not the source of truth for `live`.
  It carries three migration candidates plus SEO, catalog, bundle and other
  changes; its branch also removes current focused Feed tests. Review only
  necessary Feed changes and never merge the PR wholesale.
- `live` has no Feed migration. PR #31's
  `20261203200000_add_inspiration_feed_and_catalog` creates twelve Feed/catalog
  tables and depends on the earlier PR migrations
  `20261124010000_add_seo_publishing_controls` and
  `20261124030000_add_seo_content_update_proposals`. Production migration
  history and table state are unknown.
- Vercel confirms that `quotexbert-production` has a Production-scoped
  `DATABASE_URL`; do not expose its value. Its exact Neon project/branch remains
  unmatched. Read-only inspection of the Neon `quotexbert` project's
  `production` branch found `_prisma_migrations` entries `0_init` and
  `20261104130000_add_seo_article_workflow`, with no Feed tables, but this
  branch has not been verified as Vercel Production's target. Neon reports a
  six-hour history-retention window; a usable recovery point for the actual
  Production database is unverified. Match the exact connection and verify
  schema/recovery read-only before requesting approval for exact migrations.
- Current verified Production release: `ffbf744` (Ready). Feed baseline
  verification commit `8bff225` remains in its history. Branding commit `c725199`
  remains the recorded logo/favicon/homepage release within its history.
- Local PostgreSQL rehearsals and mocked storage tests do not prove Production
  readiness. Complete isolated real Blob upload/display, mobile workflow,
  contact/privacy and paid-lead bypass tests with non-production data. Image
  contact details, QR codes, private information and rights still require
  documented human review before publication. Obtain separate approval for
  migration, recovery and feature activation.

## Blog AI Studio

- Existing implementation: `app\admin\blog`, `app\api\admin\seo-articles`,
  `app\api\cron\seo-drafts`, `lib\seo` and `lib\ai-usage-budget.ts`.
  The existing cron is Monday, Wednesday and Friday at 14:00 UTC. Drafting is
  hard-disabled; automatic publication remains disabled.
- Local PostgreSQL tests cover simultaneous monetary reservations, exhaustion,
  persistent holds, missing usage, reconciliation, month-boundary accounting,
  duplicate slot constraints, admin approval, explicit publication and sitemap
  visibility. Mocked tests cover scheduling, validation and the disabled gate.
  Real provider reconciliation, generation-level deduplication and full metadata
  rendering remain outstanding.
- Before activation, verify a supported model, conservative context/token
  pricing and dedicated provider key; obtain explicit spending approval. Set
  `SEO_DRAFT_OPENAI_API_KEY`, `SEO_DRAFT_BUDGET_APPROVED`,
  `SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS`,
  `SEO_DRAFT_CONTEXT_WINDOW_TOKENS`,
  `SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION`,
  `SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION`,
  `AI_GLOBAL_DAILY_REQUEST_LIMIT` and `CRON_SECRET` only through authorized
  configuration. Verify provider limits and billing reconciliation before a
  separately reviewed change removes the hard block. Keep human approval.
- On uncertainty, retain reservations, disable drafting and investigate provider
  billing; do not silently release unknown charges. Existing SEO migration
  history and recovery must be verified before schema changes.

## AI HQ relay

- PR #32 contains the existing consent UI and data, internal relay and
  acknowledgement APIs. The separately integrated `lib\ai-hq-relay-auth.ts`
  is not connected to a live endpoint. Preserve the newer
  `app\create-lead\page.tsx`; reconcile consent into it selectively.
- PR #32's `20261204173000_ai_hq_consent_relay` targets `"Lead"` while the
  current baseline creates `public.leads`. The original failed locally; a
  corrected, local-only candidate succeeded. Production history is unknown:
  do not edit an applied shared migration. Choose an immutable reviewed
  migration only after checking actual history and schema.
- The original relay's nonce expiry was too short for future-dated requests
  within the allowed clock skew. The reusable signing helper retains the nonce
  through the entire acceptance window, but persistent replay protection,
  consent, acknowledgement, duplicates, audit history, failure recovery and
  HQ-side processing still require isolated end-to-end tests. Pattern-based
  redaction cannot guarantee removal of all identifying information.
- The PR uses `AI_HQ_RELAY_SHARED_SECRET`,
  `AI_HQ_REVIEW_CONSENT_ENABLED` and
  `NEXT_PUBLIC_AI_HQ_REVIEW_CONSENT_ENABLED`. Leave them disabled/unconfigured
  until the integration, privacy review, migration, recovery procedure and
  activation are separately approved. On failure disable consent and relay
  access, preserve undelivered records and audit logs, and obtain approval
  before any database restore or destructive repair.
