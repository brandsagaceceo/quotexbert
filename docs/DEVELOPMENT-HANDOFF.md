# QuoteXbert development handoff

Checkpoint: 2026-12-05 UTC. This file records verified facts and outstanding
work so a new session need not rely on earlier chat history. Recheck branch,
deployment, and worktree status before acting; this is a snapshot, not proof of
the current state after later changes.

## Operating rules and source of truth

- The existing Production project is `quotexbert-production`, served at
  `https://www.quotexbert.com`; the authoritative Production branch is `live`.
  Work in the existing `C:\Users\quote\QuoteXbert-ai-qa` checkout. Do not
  create a new worktree or replace completed features with duplicate systems.
- Preserve `C:\Users\quote\QuoteXbert` and its 45 untracked recovery entries;
  do not generate assets, run cleanup, or perform release work in that checkout.
- Use one coding session, sequential focused tests, no parallel builds or
  persistent development server. Preserve the existing QX icon and wordmark,
  maroon design, homepage carousel, navigation, Stripe subscriptions, private
  homeowner photos, and all existing worktrees and branches.
- No production database migrations, changes to production data, feature
  activation, public test jobs, contractor outreach, paid lead unlocks, Stripe
  changes, or paid AI calls without the relevant explicit approval.
- Do not print, commit, or share credentials, environment files, private customer
  data, or connection strings. The proposed USD $10 monthly Blog allowance is
  not authorization to spend.

## Approved cross-platform brand source of truth

- `components/Logo.tsx` is the authoritative web logo component. The approved
  master artwork is `public/branding/quotexbert-qx-icon.png` and
  `public/branding/quotexbert-wordmark.png`; the `*-display.webp` derivatives
  are used by the responsive web logo.
- `scripts/generate-favicons.mjs` derives the ICO, web/PWA icons, email lockup,
  Open Graph/Twitter cards, Android launcher/splash assets, and iOS app/splash
  assets from those approved masters. Regenerate them with
  `node scripts/generate-favicons.mjs`; do not hand-edit generated files or
  replace the artwork.
- `app/favicon.ico`, the public favicon/icon aliases, `public/manifest.json`,
  social metadata in `app/layout.tsx`, and the email/browser-notification image
  URLs use the QX artwork. Versioned URLs use `qx-brand-1` to avoid stale
  browser and social-preview caches.
- `app/globals.css` defines the brand tokens: `--brand: #800020`,
  `--brand-dark: #600018`, and `--brand-light: #a0002a`. Tailwind theme colors
  and generated native color resources reference these values. Keep semantic
  error, warning, success, and chart colors distinct from brand colors.
- Robot artwork may remain as a character or illustration, but must not be
  reintroduced as the QuoteXbert company logo.
- The cross-platform branding release was verified on `www.quotexbert.com` at
  Production commit `c725199`; its Vercel Production check completed
  successfully.

## Homepage, carousel and logo source of truth

- `app/page.tsx` is the single authoritative homepage. It renders the existing
  `components/HomepageJourneyCarousel.tsx`; do not create or merge a parallel
  homepage implementation.
- `components/Logo.tsx` is the authoritative logo component. It uses the
  approved `public/branding/quotexbert-qx-icon-display.webp` and
  `public/branding/quotexbert-wordmark-display.webp` assets, with responsive
  sizing and optical alignment in `styles/branding.css`. The header wordmark is
  sized to 4.5 times the icon width and vertically centered. Its masters and
  generated favicon/native derivatives are documented above.
- The existing carousel, transitions, mobile photo positions, and public
  credited images remain authoritative. Image provenance is recorded in
  `public/homepage/photography-credits.json`.
- The existing carousel now opens on the job-posting banner so it does not
  repeat the homepage introduction's estimate headline.
- Approved banner copy and working destinations:
  1. “Post a Job From a Picture. Get Local Contractor Bids.” → `/create-lead`
  2. “Take a Picture. Get an Instant Home Renovation Estimate.” →
     `#estimator-tool`
  3. “Plan Your Renovation With QuoteXbert.” → `/guides`
  4. “See Your Renovation Before You Start.” → `/visualizer`
  5. “Browse Renovation Ideas and Get Inspired.” → `/visualizer-library`
  6. “Contractors: Find Local Renovation Jobs.” → `/contractor/jobs`
- Production reports `GET /api/ai/assistant` as disabled. The planning banner
  therefore links to the existing guides instead of claiming AI planning is
  available. Do not enable the AI feature flag as part of this homepage release.
- The approved logo styling remains in `styles/branding.css`; the header
  navigation and carousel-order polish is in commit `c9b3799`. No logo artwork,
  database migration, or environment-variable change was required.
- `release/homepage-visuals-v1`, `feat/homepage-burgundy-motion`,
  `feat/qx-logo-wordmark`, and
  `integration/release-1-homepage-security-preview` are historical references
  only. Do not merge them wholesale; in particular, keep private banner-review
  assets and logic out of Production.

## Approved header navigation

- `app/_components/site-header.tsx` is the single authoritative header. Extend
  it rather than adding a parallel navigation system.
- Visitors and homeowners see AI Estimate (`/`), Post a Job (`/create-lead`),
  For Contractors (`/contractors/join`), and More. Visitors retain Sign In and
  Get Started.
- Signed-in contractors get Browse Jobs (`/contractor/jobs`) as their
  role-appropriate action; signed-in users retain Messages, notifications,
  account access, and sign out. The notification bell is mounted once for
  desktop and mobile.
- More contains Renovation Costs (`/renovation-costs`), Renovation Guides
  (`/guides`), Blog, About, Contact, and Affiliate Program. Keep these pages
  and their footer links; do not promote secondary education links into primary
  navigation.
- Keep header actions and the notification panel in the burgundy/maroon palette
  without orange gradients. Preserve the existing approved logo component,
  assets, proportions, and optical alignment.

## Verified Production and tests

The verified Production branch head is `8bff225` (`fix: harden Inspiration
Feed submissions`). Its Vercel Production deployment is Ready and assigned to
`www.quotexbert.com`. The public homepage loads; `/feed` and
`/api/inspiration/posts` return 404 while the Feed flags are unset. The earlier
branding release `c725199` was checked for QX icons, social cards, desktop and
mobile header, and carousel.

The Feed implementation remains disabled in Production.

After that release, the homepage and signed-in homeowner saved-project and job
APIs, contractor jobs API, and admin SEO API returned 200. Anonymous admin SEO
and cron requests returned 403 and 401; Feed pages and APIs returned 404.
These are read-only endpoint checks, not complete workflow acceptance tests.

The approved homepage, homeowner identity and private-photo fixes, saved-project
handoff and Blog review UI are already released. A private estimate-to-project
handoff was verified earlier; do not publish a test job. The 26 historical
TypeScript diagnostics were resolved in `b11614b9a3015015765b46ee3059e12b579c09d6`.
The latest `npm.cmd run typecheck` passed with zero diagnostics. The local
production build passed but logged the known missing local `DATABASE_URL`
prerender warning.

`75af112` fixed a real Feed submission/comment failure: Prisma `$queryRaw`
could not deserialize PostgreSQL advisory lock's `void` return. Both paths use
`$executeRaw` instead. Focused homeowner, authorization, Feed, Blog, Stripe,
private-photo and HQ-signature tests passed. See the [master task list and
release plan](./FEATURE-RELEASE-READINESS.md) for precise coverage and gaps.

## Isolated marketplace verification

The private marketplace test path is closed unless both
`MARKETPLACE_TEST_HOMEOWNER_USER_ID` and
`MARKETPLACE_TEST_CONTRACTOR_USER_ID` are configured with distinct, valid
database user IDs. If either setting is present but invalid or incomplete,
job-posting and authenticated AI-estimate requests are unavailable until the
configuration is corrected. With both settings absent, test isolation is
disabled and the normal homeowner posting flow remains available; never begin
a synthetic test until the IDs are configured and verified.

Posts by the designated homeowner are marked seeded and visibly labeled
`[QX TEST]`; only the paired contractor can discover and accept them. Saved
projects and estimates use the authenticated homeowner identity when creating
that seeded job, even when the source record belongs to a linked legacy ID.
Test-job email notifications and daily digests are suppressed, and the main
paid estimator plus the alternate estimate endpoint block the signed-in test
homeowner. The test quote flow uses the existing manual quote builder.
For the configured test contractor, pending acceptance limits are separate for
the paired test jobs and real jobs. Other contractors retain the normal limit.

Test jobs, quotes, conversations, projects, estimates and photos are retained
until cleanup is explicitly approved. Test-job/project photo edits that would
remove stored photos are rejected. Do not set Production IDs, deploy, create
test records or perform cleanup without the owner's separate approval.

## Isolated PostgreSQL

The existing local PostgreSQL 17 cluster was created solely for fictional test
data under `%LOCALAPPDATA%\QuoteXbert\local-postgres`, with loopback-only
binding, SCRAM and a current-user-protected password. It was stopped at the
checkpoint. [Local instructions](./LOCAL-POSTGRES-TESTING.md) describe the
guarded start, test and stop commands. The runner constructs its own connection,
checks the listener process and database marker, and does not use a supplied
Production `DATABASE_URL`. Do not run raw migration or seed commands against an
unidentified database.

The local database has the two migrations from `live` in Prisma history. The
three original PR #31 SEO/Feed migrations were also rehearsed as SQL in a
transaction, but **not** registered in Prisma migration history. A local-only
corrected HQ candidate was rehearsed too. Do not rerun these rehearsals on the
same cluster or interpret the local state as Production migration history.
The guards refuse to reapply existing objects.

Real PostgreSQL tests passed for concurrent Blog reservations, exhaustion,
unresolved holds, settlement and month accounting; unique article slots,
administrator approval and local sitemap publication; and fictional Feed
submission, moderation, likes, saves, reporting, blocking, comment rate limits
and response privacy. Feed authentication and image storage were mocked. No
provider or cloud database was used.

## Blockers and exact next steps

1. **Production database:** Vercel confirms that `quotexbert-production` has a
   Production-scoped `DATABASE_URL`; its value must remain private. The exact
   Neon project/branch targeted by that connection has not been matched. A
   read-only inspection of the Neon `quotexbert` project's `production` branch
   found `_prisma_migrations` entries `0_init` and
   `20261104130000_add_seo_article_workflow`, with no Feed tables, but it has not
   been established that this is the database connected to Vercel Production.
   Neon reports a six-hour history-retention window; a usable recovery point
   for the actual Production database has not been verified. Do not infer
   Production schema state from this unlinked branch or local tests. Match the
   connection to its exact Neon project/branch and verify schema and recovery
   read-only; obtain approval for the exact SQL and recovery point before any
   migration.
2. **Feed:** `live` already contains the Feed pages, single-image component,
   post/comment/action APIs, admin review UI, private Blob image handling,
   contractor-portfolio reuse, post permissions, likes, saves, reporting,
   blocking, contact-content checks and focused tests. PR #31 remains open
   against `main` and diverges substantially; its three candidate migrations
   are not on `live`. Do not merge it wholesale. Blob-related environment
   variable names were present, but Production store association and write
   access were not verified. Both `INSPIRATION_FEED_ENABLED` and
   `INSPIRATION_DATABASE_READY` are absent, so Feed routes remain disabled.
   The Production database and its tables are unverified, and no real upload
   was created in Production. Human review of image contact details, QR codes,
   private information and image rights remains mandatory. Keep both flags
   unset until database/recovery approval, isolated real-storage verification,
   moderation staffing and separate activation approval.
3. **Blog:** The existing scheduler is Monday/Wednesday/Friday at 14:00 UTC,
   but paid drafting is hard-disabled and automatic public publishing remains
   off. Verify a supported model, structured outputs, token limits, actual
   provider pricing and billing reconciliation, full generation-level duplicate
   handling and metadata. Obtain explicit budget approval and a dedicated key
   before considering a separately reviewed activation. Keep human approval.
4. **HQ:** Reconcile #32 selectively with current `live`; do not overwrite
   `app\create-lead\page.tsx`. The PR's migration alters `"Lead"` while the
   current baseline maps the table to `leads`; its original SQL failed locally,
   and a local corrected candidate succeeded. Do not rewrite an applied shared
   migration: Production history remains unknown. The signing helper from #32
   was preserved with a corrected replay-window expiry but is not connected to
   a live relay. Complete consent, replay persistence, acknowledgement,
   idempotency, audit, failure recovery and end-to-end privacy tests; locate and
   verify the HQ-side consumer. Pattern-based redaction is not a privacy proof.
5. **Billing:** Preserve #30; pricing is unapproved. Keep lead credits separate
   from AI credits and retain existing Stripe checkout/subscription behavior.
   No new paid system should be enabled without approved prices and isolated
   Stripe test-mode acceptance.

## Existing branches, worktrees, and local-only material

All existing worktrees remain in place. The `live` checkout was clean after
the application release. The separate `C:\Users\quote\QuoteXbert` checkout is
on `recovery/security-hardening-2026-11-19` and had 45 untracked entries,
including diagnostics, logs and a preview directory. They were not read in
full, committed, deleted, or pushed; they may contain sensitive data. Review
them locally before deciding whether anything is safe and necessary to save
elsewhere. They are **not** a clean working tree or a GitHub backup.

Existing branches for #21, #23, #24, #28, #30, #31 and #32 remain preserved;
do not merge older branches wholesale. The local
`integration/spring-2027-staging` and `security/quotexbert-hardening` branch
tips are ahead of their same-named remote refs, but their current tip commits
are reachable through other existing remote branches. They were not reset,
force-pushed, or moved. Confirm reachability again before any cleanup.

Private banner review material remains outside the repository. Preserve all 12
recovered desktop/mobile files unchanged. On 2026-12-05, the owner confirmed
that the six final banners use real photographs with ChatGPT-assisted additions
and enhancements. This is an owner attestation, not independently verified
photo provenance. Local browser download history ties the package and six
desktop WebP files to a ChatGPT conversation, but not to the underlying photo
sources; that conversation was inaccessible for review.

The original package notes that the photographs were owner-supplied and their
stock licenses were not verified. Pexels and Unsplash were discussed as
possible sources, but no per-photo listing, creator, or license was identified.
The existing fallback-photo credits do not establish provenance for these
custom photographs, and visual resemblance is not a source match. No obvious
brand marks or watermarks were seen; that does not establish photo rights.
Keep all six photographs private until each source and commercial-use permission
is documented. Exclude the rejected `visualize-phone` draft.

### Focused visual source-matching checklist

For each photographic background—`estimate`, `local-bids`, `ai-planning`,
`visualize-kitchen`, `inspiration`, and `contractor`:

- [ ] Preserve the approved desktop/mobile files and composition; compare a
  candidate to the original photograph's distinctive details, not merely its
  renovation subject or color palette.
- [ ] Use reverse-image lookup only in an owner-authorized service. Do not
  upload the private images to an external service without approval. Where an
  exact source listing is already known, compare the listing image directly.
- [ ] Confirm the exact original listing and creator, and record its URL and
  source identifier in the existing private licensing manifest.
- [ ] Verify the applicable license permits commercial website publication
  and the edits/derivatives used in the banner; retain the license evidence
  and access date. A search result or visual resemblance alone is not proof.
- [ ] If no source and rights can be verified, keep that photograph private.
  Propose a properly licensed substitute for that background only and obtain
  owner approval before changing the approved artwork.

Do not redesign or regenerate the banners, create another carousel, or include
the rejected phone-visualization draft.

## Resume safely

1. Inspect `git status --short --branch` in the relevant existing checkout and
   `git worktree list` before editing. Preserve unrelated work.
2. Read [release readiness](./FEATURE-RELEASE-READINESS.md),
   [local PostgreSQL testing](./LOCAL-POSTGRES-TESTING.md), and
   [AI usage budget](./AI-USAGE-BUDGET.md). Start the local cluster only for
   guarded tests and stop it afterward.
3. Prioritize the highest unblocked item above. Run focused tests and
   `npm.cmd run typecheck` sequentially; do not enable gated features.
4. For an independently safe release, review the exact diff, push to `live`,
   verify the specific Vercel Production commit and domain, and record actual
   live results separately from mocks or isolated tests.
