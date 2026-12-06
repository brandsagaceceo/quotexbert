# QuoteXbert Master Production Roadmap

Status legend: DONE, PARTIAL, BLOCKED, NOT STARTED, DEFERRED.

This is the single development checklist for the existing QuoteXbert platform.

## Batch A - Business Model Foundation

### 30-day contractor free trial removal
- Feature/task: Remove automatic 30-day trial access for new contractor signups and subscriptions.
- Existing code: `app/api/subscriptions/create-checkout/route.ts`, `app/api/subscriptions/activate/route.ts`, `lib/subscription-entitlements.ts`, `app/api/webhooks/stripe/route.ts`, `lib/subscription-access.ts`.
- Status: PARTIAL
- Remaining work: Confirm Stripe Dashboard and live price configuration do not create trial periods; remove or replace remaining legacy marketing copy.
- Dependencies: Stripe Dashboard review and owner confirmation of external trial settings.
- Approval requirements: Stripe subscription/trial settings changes require owner authorization. Production database changes are not required.
- Deployment commit: Not yet deployed.
- Acceptance criteria:
  - New checkout sessions require a paid `active` subscription.
  - No code-generated Checkout Session uses `trial_period_days` or Stripe free-trial data.
  - Public copy does not advertise a 30-day or free trial.
  - Existing `trialing` records remain readable and preserve contractual entitlements; they are not cancelled or overwritten.

### Contractor category subscriptions
- Feature/task: Subscription tiers, category entitlements, checkout and webhook handling.
- Existing code: `app/contractor/subscriptions/page.tsx`, `app/api/subscriptions/create-checkout/route.ts`, `app/api/subscriptions/activate/route.ts`, `lib/subscription-plans.ts`, `lib/categories.ts`.
- Status: PARTIAL
- Remaining work: Resolve final category/tier taxonomy and validate live Stripe product/price IDs without changing approved prices.
- Dependencies: Final business approval for category grouping and pricing.
- Approval requirements: Monthly prices, category reassignment and promotional economics require owner approval.
- Acceptance criteria: Existing paid subscribers keep access; category grants are server-verified; excluded categories do not unlock leads.

### Lead-credit ledger
- Feature/task: Separate lead-credit balance, purchases, transaction history, unlock deductions and refunds.
- Existing code: Search the existing implementation before changes; keep one authoritative wallet and ledger.
- Status: NOT STARTED (pending repository inventory)
- Remaining work: Inventory models, APIs and UI; complete only missing supported capabilities.
- Dependencies: Stripe lead-credit values and charge approval.
- Approval requirements: Conversion values, charges and refunds require owner approval.
- Acceptance criteria: Atomic deduction, duplicate prevention, failed transaction recovery and administrative audit trail.

### Prepaid AI credits
- Feature/task: Contractor-specific prepaid AI wallet and usage ledger.
- Existing code: Search existing AI usage and wallet implementations before changes.
- Status: NOT STARTED (pending repository inventory)
- Remaining work: Inventory provider routing and accounting; complete balance and usage surfaces without live charging.
- Dependencies: Existing AI provider routing and usage records.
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
- Batch D: Unified AI assistant, saved projects and visualizer.
- Batch E: Blog AI Studio, SEO and affiliates.
- Batch F: Contractor AutoPilot, CRM, receipts and profitability.
- Batch G: AI HQ integration, phone preparation, optional payments and mobile API readiness.
- Batch H: Production human/browser acceptance testing and spring launch readiness.
