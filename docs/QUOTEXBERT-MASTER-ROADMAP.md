# QuoteXbert Master Production Roadmap

Status legend: DONE, PARTIAL, BLOCKED, NOT STARTED, DEFERRED.

This is the single development checklist for the existing QuoteXbert platform.

## Batch A - Business Model Foundation

### 30-day contractor free trial removal
- Feature/task: Remove automatic 30-day trial access for new contractor signups and subscriptions.
- Existing code: `app/api/subscriptions/create-checkout/route.ts`, `app/api/subscriptions/activate/route.ts`, `lib/subscription-entitlements.ts`, `app/api/webhooks/stripe/route.ts`, `lib/subscription-access.ts`.
- Status: DONE
- Remaining work: Confirm Stripe Dashboard live subscription defaults do not create trial periods. This external setting is not verifiable from repository code and must not be assumed completed.
- Dependencies: Stripe Dashboard review and owner confirmation of external trial settings.
- Approval requirements: Stripe subscription/trial settings changes require owner authorization. Production database changes are not required.
- Deployment commit: `01765ea`
- Acceptance criteria:
  - New checkout sessions require a paid `active` subscription.
  - No code-generated Checkout Session uses `trial_period_days` or Stripe free-trial data.
  - Public copy does not advertise a 30-day or free trial.
  - Existing `trialing` records remain readable and preserve contractual entitlements; they are not cancelled or overwritten.

### Contractor category subscriptions
- Feature/task: Subscription tiers, category entitlements, checkout and webhook handling.
- Existing code: `app/contractor/subscriptions/page.tsx`, `app/api/subscriptions/create-checkout/route.ts`, `app/api/subscriptions/activate/route.ts`, `lib/subscription-plans.ts`, `lib/categories.ts`.
- Status: PARTIAL
- Remaining work: Reconcile the existing tier plan and detailed category groups. Do not move existing subscriptions or activate proposed premium group pricing until approved.
- Dependencies: Final business approval for category grouping and pricing.
- Approval requirements: Monthly prices, category reassignment and promotional economics require owner approval.
- Acceptance criteria: Existing paid subscribers keep access; category grants are server-verified; excluded categories do not unlock leads.

### Lead-credit ledger
- Feature/task: Separate lead-credit balance, purchases, transaction history, unlock deductions and refunds.
- Existing code: `lib/billing.ts`, `lib/subscription-access.ts`, `app/api/claim-lead/route.ts`, `app/api/jobs/[id]/accept/route.ts`, `app/api/admin/lead-pricing/route.ts`, `components/ClaimLeadButton.tsx`, `prisma/schema.prisma`.
- Status: PARTIAL
- Remaining work: The direct-charge claim path is intentionally disabled and ordinary leads use category-subscription entitlement checks. A dedicated credit balance/ledger, purchase flow, atomic unlock, refund restoration and duplicate-unlock prevention are not present and must not be invented from legacy pricing UI.
- Dependencies: Final lead-credit conversion values and approved charge/refund model.
- Approval requirements: Live credits, charge values and refund behavior require owner approval.
- Acceptance criteria: One authoritative ledger, ordinary subscribed-category leads are never charged twice, duplicate unlock is idempotent, failed and refunded transactions restore credits correctly.

### Prepaid AI credits
- Feature/task: Contractor-specific prepaid AI wallet and usage ledger.
- Existing code: `lib/ai-usage-budget.ts`, `app/api/seo-drafts` and existing analytics-based SEO budget records.
- Status: PARTIAL
- Remaining work: A global/SEO usage-budget implementation exists, but there is no contractor-specific prepaid AI wallet or top-up ledger. Keep it separate from lead credits and do not create a parallel wallet.
- Dependencies: Existing AI provider routing and approved model-cost accounting.
- Approval requirements: Top-up prices and live provider spending require owner approval.
- Acceptance criteria: AI credits remain separate from lead credits and usage deductions are auditable.

### Contractor rewards
- Feature/task: Verified profile, response, quote and completion rewards with abuse caps.
- Existing code: Search existing reward and metric implementations.
- Status: PARTIAL
- Remaining work: Complete only verified, existing-system reward flows.
- Dependencies: Legitimate completion and response records.
- Approval requirements: Monetary or purchased-credit rewards require owner approval.
- Acceptance criteria: No self-reported or duplicate rewards; caps and audit history exist.

## Remaining Batches

Inventory and reconcile each feature before implementation. Existing code locations and statuses will be completed as work is verified:

- Batch B: Core homeowner/contractor marketplace lifecycle and scheduling.
- Batch C: Inspiration Feed implementation and release blockers.
  - Existing code: `app/feed/page.tsx`, `components/InspirationFeed.tsx`, `app/api/inspiration/posts/route.ts`, `app/api/admin/inspiration`, `lib/inspiration`, `prisma/schema.prisma`.
  - Status: PARTIAL / BLOCKED
  - Remaining work: Complete only existing Feed code and UI. Production migration, recovery point and Blob association are unverified, so database activation and public enablement remain blocked.
  - Existing safe UI/API: one prominent-image feed, categories, likes, saves, follows, comments, reports, blocks, submissions, moderation and image normalization.
  - Release blockers: approved exact migration, actual Production database/recovery verification, isolated real Blob verification, and owner approval to enable both feature flags.
- Batch D: Unified AI assistant, saved projects and visualizer.
- Batch E: Blog AI Studio, SEO and affiliates.
- Batch F: Contractor AutoPilot, CRM, receipts and profitability.
- Batch G: AI HQ integration, phone preparation, optional payments and mobile API readiness.
- Batch H: Production human/browser acceptance testing and spring launch readiness.
