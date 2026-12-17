# QuoteXbert Visual QA Harness

Standalone Playwright screenshot + layout-check tooling. **Not part of the app runtime.**
All output folders (`qa-screenshots/`, `qa-auth/`) are git-ignored. No credentials are stored
in source control.

## Public routes (no login required)

```powershell
# 1. Start the app in one terminal
npm run build ; npm start        # or: npm run dev

# 2. Run the public harness in another terminal
node scripts/qa-visual.mjs
```

Checks per route × viewport: horizontal overflow (`scrollWidth > clientWidth`), console/page
errors, failed same-origin requests, load failures. Screenshots are **viewport-only**
(`fullPage: false`) captured as top/mid/bottom sections so no image exceeds 8000px.

Viewports: 320×568, 375×812, 390×844, 430×932, 768×1024, 1440×900.
Output: `qa-screenshots/<viewport>/<route>-<section>.png`.

## Authenticated routes (login required)

Clerk's hosted sign-in resists headless automation, so we use **manual storage-state capture**.
No passwords are read or committed by the tooling — you log in by hand once per role.

```powershell
# Capture a homeowner session (opens a headed browser to sign in by hand)
$env:QA_ROLE="homeowner"; node scripts/qa-auth-setup.mjs

# Capture a contractor session
$env:QA_ROLE="contractor"; node scripts/qa-auth-setup.mjs

# Run the authenticated harness (uses the saved sessions)
node scripts/qa-visual-auth.mjs
```

Output: `qa-screenshots/auth/<role>/<viewport>/...`. Also flags redirect-loops/auth kickouts
and double-dollar (`$$`) rendered text.

## Environment variables

| Variable | Purpose | Default |
| --- | --- | --- |
| `QA_BASE_URL` | Base URL the harness targets | `http://localhost:3000` |
| `QA_ROLE` | Role to capture in `qa-auth-setup.mjs` (`homeowner` \| `contractor`) | `homeowner` |

The app's own Clerk keys (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`) must be a
**matching pair** in your local `.env` for authenticated capture to work. A mismatch causes a
sign-in redirect loop (observed locally), which blocks the authenticated harness.

## Shared Vercel Preview staging

Use the `quotexbert-production` Vercel project's Preview deployments as the
single shared staging target. Configure Preview variables at the project-wide
Preview scope so new PR branches do not silently fall back to Production
authentication or branch-specific test settings:

- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` must come from a
  dedicated Clerk development instance whose allowed domains include the
  Preview host. Never copy Production Clerk keys into Preview.
- `DATABASE_URL` must point to a dedicated non-production PostgreSQL database
  containing only synthetic test data. Build its schema from reviewed
  migrations; do not branch or restore from a database containing customer data.
- Set `QUOTEXBERT_PREVIEW_ISOLATED=true` and feature-specific Preview gates only
  after the isolated database schema and recovery process are verified. Keep
  Production-scoped variables and feature gates unchanged.
- For Feed smoke tests, set `INSPIRATION_FEED_ENABLED=true` and
  `INSPIRATION_DATABASE_READY=true` only after the staging database has the
  required Feed schema. Keep paid SEO drafting, live billing and credit spending
  disabled in staging.

Use fictional homeowner, contractor and administrator accounts. Set `QA_BASE_URL`
to the PR Preview URL, capture each role's storage state manually with
`qa-auth-setup.mjs`, then run `qa-visual-auth.mjs` at the documented viewports.
Keep credentials and `qa-auth/*.json` out of source control and logs. A green
build check is not sufficient for release: verify the Preview homepage, Feed,
sign-in, role dashboards and intended test writes before merging.

## Storage-state files (git-ignored)

- `qa-auth/homeowner-state.json`
- `qa-auth/contractor-state.json`

These contain live session tokens — never commit them (already in `.gitignore`).
