# QuoteXbert Master Production Roadmap

Status legend: DONE, PARTIAL, BLOCKED, NOT STARTED, DEFERRED.

This is the single development checklist for the existing QuoteXbert platform.

## Batch A - Business Model Foundation

### 30-day contractor free trial removal
- Feature/task: Remove automatic 30-day trial access for new contractor signups and subscriptions.
- Existing code: `app/api/subscriptions/create-checkout/route.ts`, `app/api/subscriptions/activate/route.ts`, `lib/subscription-entitlements.ts`, `app/api/webhooks/stripe/route.ts`, `lib/subscription-access.ts`.
- Status: DONE
- Remaining work: None for the code change. Do not claim external Stripe Dashboard configuration was reviewed by this code release.
- Dependencies: Stripe Dashboard review and owner confirmation of external trial settings.
- Approval requirements: Stripe subscription/trial settings changes require owner authorization. Production database changes are not required.
- Deployment commit: `01765ea` (Vercel Production Ready, independently verified by owner)
- Acceptance criteria:
  - New checkout sessions require a paid `active` subscription.
  - No code-generated Checkout Session uses `trial_period_days` or Stripe free-trial data.
  - Public copy does not advertise a 30-day or free trial.
  - Existing `trialing` records remain readable and preserve contractual entitlements; they are not cancelled or overwritten.

### Contractor category subscriptions
- Feature/task: Subscription tiers, category entitlements, checkout and webhook handling.
- Existing code: `app/contractor/subscriptions/page.tsx`, `app/api/subscriptions/create-checkout/route.ts`, `app/api/subscriptions/activate/route.ts`, `lib/subscription-plans.ts`, `lib/categories.ts`.
- Status: PARTIAL
- Development configuration: `lib/proposed-contractor-plans.ts` now contains the approved-for-development 11-plan CAD prices and separate monthly lead/AI allowances, seven-day trial allowances, and five universal-credit packages. The existing subscriptions page displays them as a disabled upcoming preview. The preview references existing category-group IDs but does not grant access or rewrite detailed categories. Existing checkout and customer entitlements are unchanged.
- Code complete locally: The existing payment page shows all 11 proposed packages, separate lead/AI allowances, the seven-day trial disclosure and five pay-as-you-go packages as an explicitly unavailable preview. `lib/proposed-contractor-plans.ts` references existing taxonomy group IDs without changing detailed categories or entitlements. A gated one-time universal-credit Checkout route requires the selected lead/AI allocations to sum exactly to the package total; the Stripe webhook validates payment, CAD amount and contractor/customer ownership before atomically crediting the purpose-specific balances with Checkout-Session idempotency. Paid subscription invoices can grant the configured monthly lead/AI allowances with invoice-key idempotency, but only when Stripe subscription metadata identifies a proposed plan. A gated proposed-subscription Checkout flow reserves one introductory trial per contractor account, validates the seven-day Stripe trial and proposed monthly price, grants only the trial allowances at trial start, and grants monthly allowances only after a paid invoice meets the plan price threshold. All new checkout, trial and grant paths remain disabled by default.
- Remaining work: Complete cross-category spending from the separate purchased-universal lead allocation, including dead-lead refund review for that ledger, before enabling that path. Connect existing AI usage to prepaid balances only after measured provider costs establish the credit conversion and limits. Review the display-only trade-group mapping before any entitlement activation. Production migration, Stripe price setup, billing transition, trial disclosure and actual unit economics still require separate approval and verification.
- Dependencies: Approved development values are not authorization to activate billing. Stripe products/prices, account transition policy, trial eligibility and production database readiness still require release approval.
- Approval requirements: These endpoints and grant handlers are default-off. Keep `PROPOSED_SUBSCRIPTIONS_ENABLED`, `PROPOSED_SUBSCRIPTIONS_DATABASE_READY`, `CONTRACTOR_TRIALS_ENABLED`, `CONTRACTOR_TRIALS_DATABASE_READY`, `SUBSCRIPTION_CREDIT_GRANTS_ENABLED`, `SUBSCRIPTION_CREDIT_GRANTS_DATABASE_READY`, `UNIVERSAL_CREDIT_PURCHASES_ENABLED` and `UNIVERSAL_CREDIT_PURCHASES_DATABASE_READY` unset until explicit activation approval and required migration/recovery checks. The additive trial migration `20261207140000_add_contractor_introductory_trials` is prepared and unapplied. No Production migration, Stripe price change, charge, trial or credit grant is authorized by the development baseline.
- Acceptance criteria: Existing paid subscribers keep access; category grants are server-verified; excluded categories do not unlock leads.

### Lead-credit ledger
- Feature/task: Separate lead-credit balance, purchases, transaction history, unlock deductions and refunds.
- Existing code: `lib/billing.ts`, `lib/subscription-access.ts`, `app/api/claim-lead/route.ts`, `app/api/jobs/[id]/accept/route.ts`, `app/api/admin/lead-pricing/route.ts`, `components/ClaimLeadButton.tsx`, `prisma/schema.prisma`.
- Status: PARTIAL
- Code release: `eed1cbb` is pushed to `live` and its Vercel Production deployment is Ready.
- Remaining work: The existing lead wallet/ledger, default-off balance/history APIs, idempotent entry helpers, category-subscription bypass, exact-lead unlock checks and refund restoration/revocation are prepared. The gated Job Board unlock prices from the existing lead-pricing table, confirms the exact price, checks eligibility and acceptance limits transactionally, and spends a complete source-attributed lead-wallet balance or (when its refund workflow and schema are ready) the separate purchased universal lead allocation; ordinary subscribed-category leads remain included and are not charged twice. The lead-access resolver recognizes refunded versus active unlocks from both ledgers. Dead-lead review now accepts either ledger's exact lead-unlock transaction, and admin approval restores the same allocation once with source provenance; the universal-ledger path remains gated by its additional database-readiness and enablement flags. The subscriptions page exposes problem reporting for both sources. These refund, unlock and UI changes are local and not deployed. Existing AI entry points do not yet consume prepaid allowances. The subscriptions page combines lead, AI and (when available) universal balances while retaining separate source ledgers. The assumptions-based unit-economics calculator requires explicit inputs and contains no invented historical metrics. The display, calculator and transactional entitlement guard are in the Ready `e0ef0b8` deployment. Source attribution and refund provenance are in `449cc50` (Production Ready, independently verified by the owner). Universal-credit foundation `68baaca` and release tracking `cbdc24a` are pushed to `live`; `cbdc24a` Production Ready was confirmed. Allocation split `2b2afe6` is pushed to `live` and its Production deployment is Ready. The split adds separate lead/AI balances, purpose-isolated deductions/refunds, idempotent purpose-specific purchases, and wallet/API allocation display. Local code prepares default-off universal package checkout and paid-session fulfillment with a validated, non-duplicating lead/AI allocation; it is not deployed or active. Paid subscription grant plumbing is also local and gated. Focused Job Board, lead-claiming, category-access and billing checks, TypeScript, Prisma validation and production builds have passed for preceding increments. Migration `20261207120000_split_universal_credit_allocations` is prepared and unapplied; it aborts if the old universal wallet has any transaction or nonzero balance. A local, default-off dead-lead review flow supports text evidence and admin approval/rejection; no evidence-file upload/storage is included. Migrations `20261207130000_add_lead_credit_refund_reviews`, `20261207140000_add_contractor_introductory_trials`, and `20261207150000_support_universal_lead_credit_refunds` are prepared and unapplied. Migrations `20261207100000_add_credit_ledger_sources` and `20261207110000_add_universal_credit_wallet` are also unapplied in Production; review the full dependency chain and verify a recovery point before requesting migration approval.
- Dependencies: Final lead-credit conversion values and approved charge/refund model.
- Approval requirements: Production migrations, live credits, charge values and refund behavior require owner approval. Keep `LEAD_CREDITS_ENABLED`, `LEAD_CREDITS_DATABASE_READY`, `LEAD_CREDIT_REFUNDS_ENABLED`, `LEAD_CREDIT_REFUNDS_DATABASE_READY`, `UNIVERSAL_CREDITS_ENABLED`, `UNIVERSAL_CREDITS_DATABASE_READY`, `UNIVERSAL_CREDIT_PURCHASES_ENABLED` and `UNIVERSAL_CREDIT_PURCHASES_DATABASE_READY` unset until the relevant migrations and business rules are approved.
- Activation checklist: Review and approve the exact migrations and verify a recoverable Production backup; review the proposed development configuration and display-only trade-group mapping; set up owner-approved Stripe prices/products without changing active subscriptions; approve the billing transition and any live charge activation; confirm seven-day trial eligibility, renewal/cancellation disclosures and duplicate-trial prevention; approve dead-lead refund criteria and evidence retention; measure actual AI provider costs, lead conversion/refund rates and unit economics before enabling top-ups or spending.
- Acceptance criteria: Separate authoritative ledger; ordinary subscribed-category leads bypass credit deduction; exact-lead unlocks are transactionally idempotent; insufficient balance is rejected; refunds restore credits once and revoke that unlock. Retrying an unlocked lead after refund is supported by linking each refund to its source transaction.

### Prepaid AI credits
- Feature/task: Contractor-specific prepaid AI wallet and usage ledger.
- Existing code: `lib/ai-usage-budget.ts`, existing analytics-based usage budgets, plus the new separate AI wallet/ledger models, transaction helper and read API.
- Status: PARTIAL
- Code release: Included in the Ready `eed1cbb` Vercel Production deployment.
- Remaining work: AI wallet/ledger schema, balance/history API, token/provider/cost fields, source attribution and separate AI balance/history are prepared. AI credits remain restricted to AI usage; universal purchased credits are allocated into separate lead/AI balances. Source attribution and refund provenance in `449cc50` are Production Ready (independently verified by the owner). Monthly AI allowance grant plumbing remains default-off and invoice-idempotent; grants now accept only paid subscription creation/cycle invoices, not update/proration invoices. No proposed checkout currently emits grant metadata. The existing contractor assistant has default-off source-aware reservation/settlement, failed-operation release, request idempotency and daily/monthly caps from `ea81338`. The local follow-up also reports lifetime net spend, purchased-AI allocation history and actual AutoPilot reply/qualification/estimate counts in the existing wallet UI. Actual token and provider-cost records can inform later measurement, but production provider-cost and credit-rate configuration remain unset pending verification and approval. Low-balance threshold notifications, upcoming allowance refresh display and reviewed revenue/margin reporting are not complete. Keep `AI_PREPAID_CREDITS_ENABLED`, `AI_PREPAID_CREDITS_DATABASE_READY`, `CONTRACTOR_AI_CREDIT_SPENDING_ENABLED`, `CONTRACTOR_AI_CREDIT_SPENDING_DATABASE_READY`, `UNIVERSAL_AI_CREDIT_FALLBACK_ENABLED`, `UNIVERSAL_AI_CREDIT_FALLBACK_DATABASE_READY`, `UNIVERSAL_CREDIT_PURCHASES_ENABLED` and `UNIVERSAL_CREDIT_PURCHASES_DATABASE_READY` unset until approved.
- Dependencies: Existing AI provider routing, the unapplied AI ledger migrations and approved model-cost accounting.
- Approval requirements: Production migrations, top-up prices, measured credit rates and live provider spending require owner approval. Keep AI-credit spending and universal fallback flags unset until migrations, pricing configuration and activation are approved.
- Acceptance criteria: AI credits remain separate from lead credits and usage deductions are auditable.

### Contractor AI AutoPilot
- Feature/task: Default-off AI replies for authorized homeowner-to-contractor QuoteXbert conversations.
- Existing code: Unified QuoteXbert assistant, Conversation messaging, contractor profile, notification, appointment and Quote draft workflows, and prepaid AI-credit meter.
- Status: GATED; dashboard/settings and usage reporting code is local and release-pending; not enabled or final-tested.
- Code release: `d1e26cd` is pushed to `live`; its exact Vercel Production deployment is Ready (`Production – quotexbert-production`, deployment `8334302687`). `265a459` is also deployed on `live` and performs final appointment eligibility/business-hour revalidation. Current local follow-up adds the dashboard AutoPilot switch and pre-enable checks, settings-revision validation before sending in-flight replies, and usage statistics. Additive migrations `20261207170000_add_autopilot_settings_revision` and `20261207180000_track_autopilot_usage_stats` are prepared and unapplied; the shared AutoPilot database gate must stay off until all required migrations are reviewed and applied with approval.
- Completed: Contractor-only settings API and controls; uses existing profile categories/service area; business-hour, category, conversation and reply-rate checks; default-off automatic replies; explicit permissions for qualification questions, profile answers, appointment offers and private quote drafts; per-contractor spending caps and consent-gated purchased-credit fallback; idempotent inbound-message runs; transactional message/quote/credit settlement; failed-operation credit release; human handoff notifications and conversation activity history. A dashboard control checks permission, eligible balance and remaining spending budget before enabling. Settings revisions prevent an in-flight reply from sending after a settings change. Existing wallet history now reports lifetime net AI spend and actual AutoPilot response, qualification and estimate counts.
- Remaining blockers: Apply reviewed additive migrations only after explicit approval and a verified Production recovery point; configure approved database/AI-credit/AutoPilot gates and measured provider-rate configuration. Threshold low-credit reminders, complex-task approval workflow and upcoming allowance refresh display remain incomplete. Keep all automation and financial gates off until approved; comprehensive browser acceptance testing remains for the final phase.
- Safety: Uses only authorized, active, non-seeded contractor conversations. Does not connect external messaging, accept jobs, confirm appointments, send final prices, buy leads/credits, or send quotes. Appointment offers require the existing appointment feature gate and an eligible assigned active job; reply-time checks revalidate the assignment, conversation, business hours and feature availability. Generated quote drafts are private and unsent.
- Acceptance criteria: A homeowner inquiry receives at most one permitted AI response; AI failure, stale conversation, permission changes, limit exhaustion and unsafe output do not charge credits or send a response; universal purchased credits are never used without both global activation and contractor consent.

### Proposed premium contractor categories
- Feature/task: Prepare the discussed Major Renovations, Renovation Specialists and High-Value Specialized Trades grouping.
- Existing code: `lib/categories.ts`, `lib/subscription-plans.ts`, existing contractor subscription records and entitlement checks.
- Status: BLOCKED (business taxonomy/pricing approval)
- Remaining work: Confirm exact category membership, overlapping categories and treatment of existing subscribers. Candidate renovation scope includes kitchen, bathroom and basement renovations; no mapping has been activated.
- Dependencies: Owner decision on taxonomy and monthly plan structure.
- Approval requirements: Explicit approval before changing any existing category assignment, displayed price, entitlement or Stripe price.
- Acceptance criteria: Preserve all current category IDs and paid access until migration/entitlement plan is approved.

### Contractor rewards
- Feature/task: Verified profile, response, quote and completion rewards with abuse caps.
- Existing code: Search existing reward and metric implementations.
- Status: PARTIAL
- Remaining work: Complete only verified, existing-system reward flows.
- Dependencies: Legitimate completion and response records.
- Approval requirements: Monetary or purchased-credit rewards require owner approval.
- Acceptance criteria: No self-reported or duplicate rewards; caps and audit history exist.

## Remaining Batches

- Batch B: Inspiration Feed implementation and release blockers.
  - Existing code: `app/feed/page.tsx`, `components/InspirationFeed.tsx`, `app/api/inspiration/posts/route.ts`, `app/api/admin/inspiration`, `lib/inspiration`, `prisma/schema.prisma`.
  - Status: PARTIAL / BLOCKED
  - Code complete: Existing feed cards use a vertically stacked, single-image layout sized for mobile and desktop. Before-and-after composite images are preserved uncropped in feed, detail and moderation views, and the submission form clarifies the single-composite-image requirement. The report flow uses an accessible inline form with server-supported reason choices and optional details.
  - Deployment: Production commit `ffbf744` is Ready. Before-and-after display and submission guidance are locally validated and release-pending; the public Feed remains disabled.
  - Remaining work: Continue safe UI/privacy fixes. Production migration, recovery point and Blob association are unverified, so database activation and public enablement remain blocked.
  - Existing safe UI/API: one prominent-image feed, categories, likes, saves, follows, comments, reports, blocks, submissions, moderation and image normalization.
  - Release blockers: approved exact migration, actual Production database/recovery verification, isolated real Blob verification, and owner approval to enable both `INSPIRATION_FEED_ENABLED` and `INSPIRATION_DATABASE_READY`.
- Batch C: Unified AI assistant and existing Saved Projects.
  - Existing code: `components/AIAssistantPopup.tsx`, `app/api/ai/assistant/route.ts`, `lib/ai-assistant.ts`, `app/homeowner/saved-projects`, `app/homeowner/estimates`, `app/ai-quote`.
  - Status: PARTIAL
  - Code complete: The existing assistant routes navigation requests to estimates, Saved Projects, contractor profile, jobs and contractor quote tools; it supports authenticated, read-only estimate/quote explanations, Saved Project planning, contractor profile advice, drafting help for contractor-owned editable quotes without changing or sending them, and owner-authorized read-only context for homeowner job descriptions.
  - Deployment: Estimate/quote explanations, Saved Project planning, contractor profile advice, and contractor quote-drafting help are pushed through `051dfae`; its Production deployment succeeded (Preview remains unverified). Owner-authorized job-description context is included in the Ready `ffbf744` Production deployment.
  - Remaining work: Keep the assistant behind its existing feature flag and paid-model controls; reserve full homeowner/contractor browser acceptance for the final phase.
- Batch D: Existing photo visualizer and saved-project integration.
  - Existing code: `app/visualizer/page.tsx`, `app/api/visualizer/generate/route.ts`, `app/api/visualizer/usage/route.ts`, `lib/ai-usage-budget.ts`.
  - Status: PARTIAL
  - Code complete: Visualizer generation resolves database ownership, enforces stored monthly limits and the shared AI request budget, validates descriptions and image uploads, and cleans failed private uploads. Homeowners can save before/after concepts into the existing private Saved Projects system, where both images are shown.
  - Deployment: The quota work is included in `9fd1615` (Production succeeded). Visualizer save-and-view improvements are included in the Ready `ffbf744` Production deployment.
  - Remaining work: Reserve comprehensive browser acceptance testing for the final phase. Keep unapproved pricing and Stripe checkout changes out of scope.
- Batch E: Scheduling, appointments, calendar, job progress, rewards, private CRM, receipts, expense tracking and profitability.
  - Status: PARTIAL
  - Code complete: Homeowners can now confirm a contractor-marked completion from the existing job-detail page using the existing owner-authorized confirmation API; no schema or status workflow was replaced.
  - Deployment: Completion confirmation UI and visualizer project integration are included in the Ready `ffbf744` Production deployment.
  - Code complete: Added an opt-in appointment request, confirm, decline and cancel workflow tied to existing assigned Leads and the existing homeowner-job and contractor accepted-job pages. Both participants receive preference-aware in-app notifications; overlapping requested/confirmed times are rejected. Confirmed appointments can be downloaded as private `.ics` calendar events. The additive Prisma migration is prepared but unapplied.
  - Deployment: The appointment request/API/UI foundation in `676357d` plus calendar export and notification follow-ups from `496a9af` are included in `e0ef0b8`, which is Vercel Production Ready.
  - Deployment/activation: Appointment UI and API remain unavailable unless both `JOB_APPOINTMENTS_ENABLED` and `JOB_APPOINTMENTS_DATABASE_READY` are explicitly set to `true`.
  - Blocker: Do not enable either flag until the migration is approved and applied to the intended database. External calendar provider sync and comprehensive browser acceptance testing remain incomplete; continue with other safe Batch E work meanwhile.
- Batch F: Blog AI Studio, SEO, local content, DIY guides, affiliate infrastructure, homepage navigation and mobile improvements.
  - Status: PARTIAL
  - Code complete: The existing blog detail metadata already provides canonical, Open Graph and Twitter fields. Database-backed published SEO articles now receive the same existing public fallback image as their page content for social previews. Existing product recommendations already display an affiliate disclosure and use sponsored/nofollow links; no content was published.
  - Deployment: SEO preview metadata is included in the Ready `ffbf744` Production deployment.
  - Remaining work: Continue improvements to the existing Blog AI Studio, technical SEO, approved affiliate links, homepage navigation and mobile UX without publishing unapproved content.
- Batch G: AI HQ integration points, opt-in AutoPilot, AI receptionist preparation, optional payment groundwork, iOS readiness, analytics and remaining launch requirements.
- Final phase: Comprehensive homeowner/contractor browser acceptance testing and launch readiness.
