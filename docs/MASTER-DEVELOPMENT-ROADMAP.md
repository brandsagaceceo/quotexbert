# QuoteXbert Master Development Roadmap

Last updated: 2026-11-29

## Current milestone: Release 1 homepage preview

Status: Release 1 remains a draft in PR #28. The photo-first homepage is being prepared for Preview; authenticated end-to-end testing and owner review remain release gates.

### November 29 homepage simplification

- The existing estimator is now the primary homepage action, with a direct computer/mobile photo picker, a concise three-step explanation, homeowner and contractor entry points, and the existing carousel below the main content. The old phone frame component remains in the repository for future use.
- Signing in after selecting photos temporarily stores compressed photos and project details in the browser tab and restores them on return. The local browser test confirms the draft is saved and the sign-in page opens; an actual Clerk sign-in/sign-up, return and estimate submission still require authorized Preview testing.
- The previous carousel-first desktop screenshot and mobile banner were compared with new desktop/mobile full-page captures. The new page places the estimator above the carousel and removes repetitive sections.
- Public Pexels fallback imagery remains in use. The original supplied package remains private because individual rights could not be established. Pexels commercial-use guidance and five active source pages were rechecked on November 29; the contractor-team source page returned HTTP 403 on this recheck, and its previous recorded verification remains in the public photo manifest.
- Focused homepage Playwright suite: 13 passed, including desktop/mobile selection, guest draft and sign-in navigation, entry links, mobile navigation, assistant visibility, carousel controls, reduced motion and responsive images. This does not establish a successful authenticated estimate.
- Branding tests: 5 passed. User-role authorization, notification-recipient, jobs API security, multi-contractor routing, quote authorization and private banner route checks passed. Next 15.5.29, Sharp 0.35.5 and Clerk 6.39.3 remain installed; the security patch remains an ancestor.
- TypeScript still reports the 26 previously documented errors in unrelated files. No database migration, environment configuration, or Stripe changes are included in this work or the release diff.
- **NO-GO for Production** until authorized Preview review verifies sign-in and sign-up return, restored photos, a real authenticated estimate, and the deployment checks for the final commit. Do not merge or deploy without explicit approval.

### Preview access and rollback

The Preview projects use Vercel deployment protection. Open the PR's Vercel deployment link and sign in to a Vercel account authorized for the project; request project access from its owner if access is denied. Do not disable protection.

If a future approved Production release needs rollback, have an authorized Vercel project member promote the last known-good Production deployment, then revert the release merge through a reviewed PR and verify the live site and authentication. No rollback or Production change is authorized yet.

- Restored the approved QX icon and wordmark across the existing site components and browser/app icons.
- Kept the existing six-slide carousel, routes, animation, keyboard/touch controls, and responsive layout. Replaced the phone composition with the kitchen photo directly in private local review mode.
- Simplified homepage copy and removed the redundant slide labels and chips. Kept workflow disclosures and existing route/authentication gates. Banner 3 uses capability-accurate copy because guided AI planning is disabled in the local environment; its CTA still opens the assistant and the existing disabled-state notice remains.
- The supplied package photos are served only by the allowlisted development route. Public/Preview behavior continues to use the existing licensed fallback photographs.
- All seven supplied photo subjects and their mobile variants remain unverified. The manifest has no verified source URL, photographer, or licence for any of them. Do not publish or upload them to Vercel until rights are confirmed.
- Twelve desktop/mobile banner screenshots and a homepage desktop capture are retained as session review artifacts.
- Security patch `b496922` is already an ancestor of this branch; PR #27 is separate. No duplicate security patch was applied.

### Previous session verification (November 25)

- Private banner review carousel: 9 passed, 1 fallback-only test skipped.
- Licensed public-fallback carousel: 10 passed.
- Private image-route allowlist and production-disabled checks: passed.
- Branding asset regressions: 5 passed.
- User-role authorization, notification-recipient, jobs API security, multi-contractor routing, and quote authorization tests: passed.
- Fixed the mobile assistant observer so it hides the launcher near the estimator without closing a panel opened by the user.
- TypeScript reports 26 existing diagnostics in unrelated application/test logic. No new homepage carousel diagnostics remain; do not suppress these errors.
- Installed dependencies previously verified: Next.js 15.5.29, Sharp 0.35.5, and Clerk 6.39.3. Vercel Node 22 satisfies their runtime requirements.
- PR #28 is open and both Vercel checks pass for commit `7efb94f`. The `quotexbert` Preview is https://quotexbert-git-integration-rele-de53ce-brandsagaceceos-projects.vercel.app; the `quotexbert-production` project's PR Preview is https://quotexbert-production-git-integ-96b56f-brandsagaceceos-projects.vercel.app. Both are Preview deployments, not Production, and require Vercel authentication.

## Release gates

1. Keep the supplied unverified photos private and retain licensed public fallbacks; original listings or photographer/licence evidence are required before using the supplied images publicly.
2. Verify real Clerk sign-in/sign-up, restored photo and authenticated estimate in the protected Preview.
3. Owner reviews the desktop/mobile screenshots and authenticated Vercel Preview.
4. Do not merge to Production or deploy until the owner explicitly approves.

## Subsequent priorities

After homepage review:

1. Complete touchscreen testing of the existing Blog Studio; keep automatic generation and publishing off.
2. Add mandatory signup-source selection and unobtrusive attribution capture to existing onboarding.
3. Add admin-only acquisition-source reporting to the existing dashboard using verified data.
4. Continue Search Console-backed SEO improvements without overwriting published content or enabling paid generation.
5. Continue contractor subscriptions, seven-day trials, lead credits, and separate AI credits without changing active subscriber terms or creating live prices without approval.

## Working boundaries

- Continue on `integration/release-1-homepage-security-preview`; preserve the existing staging worktree and all unrelated platform features.
- Branch commit/push and Vercel Preview are complete. Production deployment, merge, production environment changes, database migrations, and billing changes remain unauthorized.
