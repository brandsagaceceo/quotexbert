# Database-dependent release readiness

Production remains on `live`. Do not apply a production migration or enable a
feature from this checklist without identifying the actual database, checking
its complete migration history and schema, verifying a recovery point, and
obtaining approval for the exact change. Local rehearsal does not prove any of
those production facts.

## Inspiration Feed

- Existing implementation: `app\feed`, `components\InspirationFeed.tsx`,
  `app\api\inspiration`, `app\api\admin\inspiration`, and
  `lib\inspiration`. Keep `INSPIRATION_FEED_ENABLED` and
  `INSPIRATION_DATABASE_READY` disabled in Production.
- Candidates preserved on PR #31: `20261124010000_add_seo_publishing_controls`,
  `20261124030000_add_seo_content_update_proposals`, and
  `20261203200000_add_inspiration_feed_and_catalog`. Their actual production
  status is unknown. The latter creates twelve Feed/catalog tables; the
  preceding migrations support the bundle-to-blog flow. Check every pending
  migration, not just these candidates.
- A local PostgreSQL rehearsal applied the original SQL atomically. Fictional
  submission, moderation, likes, saves, comments, reports, blocking, AI labels
  and response privacy were tested against PostgreSQL; image storage was mocked.
  Complete real isolated image upload/display, mobile UI, portfolio, conversion,
  private image, paid-lead and solicitation end-to-end testing before release.
- Confirm imagery rights, moderation staffing, storage credentials and all
  privacy checks before separate activation approval. On trouble, disable both
  flags and stop writes; preserve migration history and logs. A production
  restore requires a separately approved recovery point and data-loss window.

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
