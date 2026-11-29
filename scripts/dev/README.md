# scripts/dev

Development-only utilities. **Never run against production unless explicitly documented.**

| Script | Purpose | Safe to re-run? |
|--------|---------|-----------------|
| `backfill-seeded-leads.js` | One-time: marks all existing seeded homeowner leads as `isSeeded=true` in the DB. Run with `node scripts/dev/backfill-seeded-leads.js`. | ✅ Idempotent |
| `check-lead-counts.js` | Shows total / seeded / real / visible lead counts from the live DB. | ✅ Read-only |

## Root-level seed/test scripts (also use isSeeded: true)

The following scripts in the project root also create leads with `isSeeded: true` and are safe to run in dev:

- `seed-production.js` — creates demo users + 5 seeded leads; requires `PRODUCTION_DATABASE_URL` and `CONFIRM_PRODUCTION_SEED=yes`
- `seed-toronto-jobs.js` — seeds Toronto GTA job leads (isSeeded: true)
- `seed-toronto-production.js` — same, production variant; requires `PRODUCTION_DATABASE_URL` and `CONFIRM_PRODUCTION_SEED=yes`
- `seed-job-board.js` — seeds general job board leads
- `seed-leads.js` — seeds lead data for demos
- `add-demo-jobs.js` — adds demo jobs (isSeeded: true)
- `create-realistic-jobs.js` — creates realistic demo jobs (isSeeded: true)
- `create-test-jobs.js` — creates test jobs (isSeeded: true)
- `test-full-flow.js` — creates a single test lead (isSeeded: true)
- `scripts/seed-simple.js` — simple seed for local dev (isSeeded: true)
- `scripts/test-profile-system.js` — creates test lead for review test (isSeeded: true)
- `scripts/create-test-chat-data.js` — creates test chat/lead data (isSeeded: true)

## Seeded homeowner email patterns (never real users)

- `*@example.com`
- `demo@homeowner.com`
- `homeowner@quotexbert.com`
- `demo-homeowner@quotexbert.com`
- `demo_*@*`

## Release 1 Preview isolation

The Preview guard denies requests by default. To enable the limited login and
estimator test journey on `integration/release-1-homepage-security-preview`,
the branch-specific Preview environment must use the existing
`quotexbert-release-1-test` Neon branch via `DATABASE_URL`, the matching
development Clerk keys (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and
`CLERK_SECRET_KEY`), and `QUOTEXBERT_PREVIEW_ISOLATED=true`. The guard verifies
the release branch, database endpoint and Clerk development domain. Do not
change Production settings or expose credentials.

Stripe, email, uploads, webhooks, administrative routes and other unlisted
requests remain blocked; production analytics are also disabled. Vercel
deployment protection must remain enabled. The authenticated journey and
private photo storage still require real Preview verification.

Paid estimates remain blocked until separately approved. After verifying an
isolated OpenAI project and its spending controls, the Preview-only
`OPENAI_API_KEY`, `OPENAI_PROJECT_ID`, `PREVIEW_OPENAI_PROJECT_ID`,
`PREVIEW_OPENAI_KEY_SHA256` and `PREVIEW_AI_BUDGET_VERIFIED=true` may be
configured. The SHA-256 value pins the approved key, and the two project IDs
must match. These flags are operator attestations, not proof of isolation or a
hard spending cap; provider-side limits and monitoring remain necessary.
