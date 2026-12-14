# QuoteXbert development handoff

## Stripe webhook reliability and release preparation

The existing webhook propagates subscription and invoice database failures
instead of acknowledging them, records completion only after successful
handling, and accepts retries. Invoice payment records and entitlement changes
are atomic and serialized by invoice ID; completed payments are not duplicated
or reset on repeated delivery, and stale failures do not override a recorded
payment. Subscription creation and updates use atomic database operations.
The existing credit-ledger idempotency remains authoritative. Legacy
subscriptions do not require the unfinished top-up table; known subscriptions
avoid a Stripe lookup for that check, while unknown cases are verified or fail.
Both legacy top-level and current item-level subscription billing periods are
supported. No schema migration, billing activation or real Stripe action was
performed.

Focused mocked checks, marketplace isolation, TypeScript, and offline signed
webhook tests in an identity-guarded disposable PostgreSQL database passed.
Tests simulated database failures, retries, concurrent duplicate deliveries,
missing top-up tables and failed completion logging. The disposable database
was removed and its local server stopped. The unrelated marketplace test
changes remain uncommitted.

Release remains blocked on authenticated manual Feed moderation, publishing,
commenting and contractor-denial checks, plus authenticated Social/Swipe and
Professional Job Board privacy, quote/unlock, messaging and status-refresh
checks. Verify the correct Preview, private storage and selected flags. Gallery
and image-registry migrations are unapplied; review exact dependencies,
backups and recovery before requesting separate approval. Keep Marketing
Centre ads, paid AI/credit features, advertising charges and automation off.
Read-only verification of the live Stripe endpoint, deliveries since restoration
and Stripe/database subscription synchronization is outstanding. Previously
acknowledged failures require separate investigation; do not resend events or
edit subscriptions without approval. Production deployment and each migration
remain subject to owner approval.

## Inspiration Feed galleries and collections

Gated galleries reuse the current private image optimizer, post submission and
manual moderation flow. Each additional image must be explicitly reviewed and is
served only while both its review and its parent post's publication remain
valid. Comparison is available only for a separately confirmed first/second
before-and-after pair; old composite posts remain single-image posts. Saved
collections organize existing per-user saves and do not expose contact details.
Existing likes, zoom, follows, pull-to-refresh and commenting rules are retained.

The proposed `20261214170000_add_inspiration_galleries_collections` migration
is unapplied. `INSPIRATION_GALLERY_DATABASE_READY` and
`INSPIRATION_COLLECTIONS_DATABASE_READY` default off. Approve the exact production
migration and activation separately after reviewing history and recovery.
Do not automatically apply the earlier, separately unapproved Marketing Centre
migrations as part of this rollout.
The new unapplied `20261214180000_add_inspiration_image_registry` migration
depends on the gallery migration and backfills existing gallery image paths.
Multiple-photo submissions reserve every path before upload and atomically
attach the registry rows with the post. `user.deleted` hides the owner's Feed
posts and marks registered objects for deletion under the submission lock.
The existing authenticated private-storage reconciliation endpoint checks up
to 100 due objects, preserves referenced images unless account erasure was
queued, detaches hidden inactive posts, and retries failed, interrupted and
late uploads. Suspension or moderation alone does not queue erasure. Pending uploads receive
a one-hour grace period; deletion tombstones, paths and owner IDs remain
indefinitely and are rechecked daily when the endpoint runs. Cleanup is not
immediate or guaranteed if the endpoint is not operated. This does not erase
unregistered legacy single-photo objects or all account data.

Uploads require `INSPIRATION_IMAGE_REGISTRY_DATABASE_READY` and
`INSPIRATION_IMAGE_RECONCILIATION_ENABLED`, plus
`INSPIRATION_IMAGE_RECONCILIATION_PREVIEW_ENABLED` and the isolated-preview
gate outside production. These flags default off; the existing authenticated
`/api/cron/contractor-receipt-reconciliation` endpoint has no new schedule.
Keep registry and gallery database-ready flags on after data exists even when
uploads are disabled. Before applying the migration, stop and drain older
gallery uploaders, inventory existing private objects and paths (including
unregistered interrupted uploads), review migration history and recoverability,
and rehearse the exact backfill. Approve a tombstone-retention, monitoring,
retry-frequency and storage-cost policy. Independently validate authenticated
private storage, concurrent late writes, deletion, moderation and collections
against an isolated database and real private Blob storage. The disposable
PostgreSQL rehearsal uses fictional data and mocked storage; no actual Blob
deletion was tested. Obtain separate production schema and activation approval.
Extra-image rows use `ON DELETE RESTRICT` until reconciliation detaches them.
Keep the gallery database-ready flag on after creating gallery records until
they are safely removed. No changes were made to production or paid automation.

## Job discovery and advertising — partial

The existing contractor job board has Social Feed and Swipe views behind the
build-time `NEXT_PUBLIC_JOB_BOARD_SOCIAL_MODES_ENABLED` flag, which defaults
off. Preferences are per contractor and browser, not cross-device. Reviewing a
job returns to the existing professional card; it does not unlock a lead or
submit a quote. QA screenshots use fictional local fixtures.

The Marketing Centre now provides an inquiry and manual sales-follow-up
foundation. Signed-in applicants can request placements and budgets, and
administrators can record outreach, follow-ups and proposed packages. Private
creative uploads reuse the inspiration image optimization and storage pipeline;
administrators can approve or reject images after confirming eligibility and
rights. Creative approval alone does not publish an advertisement.

Inquiry writes require `MARKETING_INTAKE_ENABLED`, `MARKETING_DATABASE_READY`,
and either an isolated Preview or `MARKETING_INTAKE_LIVE_APPROVED` in production.
Image upload and review additionally require `MARKETING_IMAGE_UPLOADS_ENABLED`.
All are off by default. The proposed
`20261214150000_add_marketing_inquiries` migration has not been applied.
After data exists, leave `MARKETING_DATABASE_READY` on while disabling intake
or uploads so owners can still view inquiries and remove private images. Image
records prevent cascading inquiry deletion until the images are removed.
Before activation, verify schema and private storage in an isolated environment,
implement and test image deletion/retention with account deletion, and obtain
separate production migration and activation approvals.

An inactive campaign foundation now supports reviewed drafts, manual approval,
separate activation and pausing, UTC start/end dates, audience and specialty
targeting, and administrator-selected placement frequency of six to eight
organic listings. Placements reuse the Job Board, Inspiration Feed, homepage,
and internal product-guide pages. All promotions link to an approved published
internal guide. Affiliate campaigns require an approved, verified, linked Amazon
product visible in the existing guide recommendations; sponsored guides must
begin with a visible sponsorship disclosure. Removing or rejecting the approved
creative prevents subsequent serving. The administrator and owner dashboards
show recorded impressions, clicks, guide visits and applicable affiliate clicks.
An impression requires 50% visibility for one second with the page visible.
These browser-reported measurements are not fraud-verified and must not be
presented as independently verified traffic or performance.

The proposed `20261214160000_add_marketing_campaigns` migration has not been
applied. Campaign records additionally require
`MARKETING_CAMPAIGNS_DATABASE_READY`; serving requires `MARKETING_ADS_ENABLED`,
`NEXT_PUBLIC_MARKETING_ADS_ENABLED`, an isolated Preview or
`MARKETING_ADS_LIVE_APPROVED` in production, global placement activation and a
separately approved and activated campaign. All new flags default off.
Scheduling only displays an explicitly activated campaign within its approved
dates; it does not create, purchase or approve campaigns automatically.
Leave the database-ready flags enabled when disabling intake/serving after data
exists, so owners can still access their inquiry images and campaign reporting.

Before any activation, obtain separate approval for both pending migrations and
production settings; verify migration history and recoverability, private blob
storage and revocation end-to-end, authenticated role/privacy and placement
behavior, product-guide availability, appropriate content rights and disclosure,
measurement integrity and retention, and account-deletion/image cleanup.
The current browser reviews use isolated fictional fixtures, not real advertisers
or a production database. Full authenticated end-to-end testing remains
outstanding; no production settings or migrations were changed.
Competing contractors must not receive direct-contact advertising; any future
paid contractor promotion must route homeowners through the existing marketplace.

## Final launch preparation — 2026-12-12

New major feature development is frozen. Use the
[authoritative launch checklist](../QUOTEXBERT-LAUNCH-CHECKLIST.md) for the
existing platform's implementation status, feature gates, configuration,
schema candidates, unresolved regressions, owner decisions and safe release
order. The checklist supersedes older development-priority instructions in
this handoff; the detailed historical evidence remains below. Further
Renovation Passport and advanced multiple-property expansion remains deferred,
not cancelled.

The checklist was prepared from development commit `5d80bf6`; it does not
verify the current production deployment or database. No production migration,
configuration, billing, paid service or external communication was activated.
The separate production-restoration branch, recovery checkout and unrelated
unstaged marketplace test modification remain preserved. The next phase is
limited to completing, deploying, activating, testing and polishing existing
platform functionality, with the approvals and gates in the checklist.

## iOS application foundation

Continued on `development/unified-quote-assistant` from `057eb29`. The existing
single Capacitor iOS project, PWA manifest, Clerk authentication, responsive
site header and role-aware mobile navigation are reused; there is no second
backend or separate homeowner/contractor app. Existing web routes cover the
requested product areas, but individual iOS workflows have not been verified.
The existing shared assistant remains in the website.

The existing mobile header now offers iOS-only homeowner or contractor tool
links to the current web pages, including the Virtual Office, customers,
appointments, project finances, quote comparison and saved projects. Existing
feature flags and authentication still apply; navigation does not activate a
tool, payment or AI action. These links will not reach the shell until its
website deployment includes this increment.

The iOS Capacitor 8 Swift package was synchronized with the installed app,
push and splash plugins. Camera and photo-library usage descriptions, native
push delegate forwarding, a bundled branded network-error screen and
HTTPS-only server configuration were added. The App plugin handles cold/warm
universal-link events for a small exact allowlist of existing paths, including
homeowner project pages and contractor settings; query strings and fragments
are rejected, and authorization remains with the existing website. No custom
URL scheme, associated-domain entitlement or
Apple domain association is enabled. Push is infrastructure only: no prompt,
registration, token storage, APNs credentials, delivery, or sending exists.
The existing profile now shows an iOS-only privacy panel with the current
notification permission, links to existing notification preferences and the
privacy policy, and guidance for changing device permissions in iPhone
Settings. It does not request permission or imply push delivery works.
The existing notification list and mark-read routes now resolve the signed-in
account server-side and reject other user IDs; legacy and mobile clients keep
their existing request shapes. This is a targeted fix, not a complete security
review.
No payment, paid service, notification, production setting or database
migration was activated.

**Not ready for TestFlight or App Store submission.** The existing
`server.url` loads the public production site, not this development branch.
Capacitor says this mode is intended for live reload, not production, and
Apple requires more than a repackaged website. Choose and implement a
production-supported native/hybrid architecture before release; the bundled
page is an error screen, not an offline copy of the app. Do not treat the
current remote WebView as an approved shipping architecture. Clerk session,
OAuth and cookie behavior, navigation, photo selection and uploads are
unverified on iOS. The existing privacy page offers a deletion request, but
there is no verified in-app account deletion and complete data-erasure flow.
Apple's [account-deletion guidance](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/)
states that ordinary apps should not require an email or support flow. The
existing Clerk deletion webhook marks accounts inactive and optionally queues
property-document erasure; it does not delete all account data. Some billing
and credit relations restrict deletion. A complete authenticated request,
identity verification, retention/erasure policy, execution, retry and
confirmation workflow must be designed and verified before enabling deletion.
Native notification preferences, secure device-token registration and
revocation, backend delivery, consent/retention, accessibility and iOS
permission management remain to be implemented and tested.

Apple [guidelines](https://developer.apple.com/app-store/review/guidelines/)
require in-app account deletion when account creation is offered (5.1.1),
and features beyond a repackaged site (4.2). Review 3.1.1 and applicable
regional exceptions for AI credits, subscriptions and lead access separately
from physical services (3.1.3(e)); the existing website's Stripe checkout has
not been reviewed or made iOS-compliant. Also review third-party sign-in
requirements (4.8), feed and messaging moderation (1.2), privacy disclosures,
third-party AI consent, SDK privacy manifests and tracking permissions.
No Apple payment flow or prices were added or approved.

**Mac / approved cloud macOS build steps:** after obtaining appropriate Apple
account and signing permissions separately, use a Mac with a compatible Xcode
and Node, clone the development branch, run `npm ci`, then `npx cap sync ios`
and `npx cap open ios`. Windows Capacitor sync generated backslashes in Swift
package paths; the checked-in package uses portable forward slashes and a Mac
sync should regenerate them correctly. Select an available simulator in Xcode,
build and exercise both roles, login/logout, camera/photo picker, app
background/foreground and network-failure retry. For a real device, configure
the approved team, bundle ID and signing profile; verify camera permissions and
revoke them in iOS Settings. Universal links additionally require the
associated-domains capability and an `apple-app-site-association` file
containing the actual Apple team and bundle IDs on the verified domain; test
cold/warm links and authentication on a device. For push, configure the approved
APNs capability, credentials, device registration/unregistration and sender,
then verify opt-in, denial and sign-out on a physical device. Finally test
approved account deletion, privacy flows, all purchase paths and App Review
requirements before requesting any distribution approval. This Windows
session cannot run Xcode, iOS Simulator, code signing or physical-device tests.

Focused deep-link, lifecycle, role-navigation and notification ownership
tests, native sync/configuration checks and source TypeScript validation
passed. The unrelated marketplace test edit is preserved.

## Voice gateway and inbound preview foundation

The isolated inbound gateway can optionally offer a keypad-only human callback
without opening an AI connection. A separate confirmation explicitly consents
to retaining the incoming number and callback request; the number is bound to
the signed call flow without putting it in the action URL. The gateway accepts
the existing consented call-storage function as an injected dependency, and
reports success only after that function succeeds. Existing unique call hashes
provide duplicate protection when the real storage function is used. Admins
can review the resulting consented records in the existing preview history;
there is no automatic notification or callback. Simulated signed requests and
loopback tests use fictional numbers. A preview-only factory wires the existing
budget, call storage and realtime connector but never starts listening; it
requires the additional unset `VOICE_RECEPTIONIST_GATEWAY_PREVIEW_ENABLED`
flag. It is not wired to a live service, and budget reservations remain held
pending reconciliation.

Added a disconnected HTTP/WebSocket gateway factory for signed Twilio inbound
requests, explicit keypad consent, time-limited signed stream tickets and
one-use reservation claims before connecting a realtime socket. It bounds
startup and socket buffers, closes the media session at its deadline and
rejects replayed tickets. A separate OpenAI Realtime connector uses the existing
OpenAI client and a fixed official endpoint; it requires preview database
readiness, `VOICE_RECEPTIONIST_PREVIEW_REALTIME_ENABLED=true` and an explicitly
configured `VOICE_RECEPTIONIST_REALTIME_MODEL`. Production is rejected.
The connector is not wired to an application route or process, and neither
setting was enabled. No telephone, paid AI request or external communication
was started. Loopback and mocked tests use fictional data only.

**Do not activate this gateway.** The socket deadline is not a verified
provider-side call hang-up, particularly during consent, crashes or outages.
The configured reservation is not a verified upper bound on all provider
charges, and unresolved reservations remain held. Verify Twilio handshake URL
normalization, real provider compatibility and hang-up behavior, establish
conservative spend limits and reconciliation, and test serializable claims in
an isolated PostgreSQL database before seeking separate activation approval.
Live call storage, spoken callbacks, summaries and staff notifications are not
connected; authenticated account handoff, explicit job-draft approval and
automatic retention are also still missing. No production migration is approved.

## Voice receptionist preview administration

The existing analytics infrastructure also holds a preview-only reservation
ledger with serializable transactions, duplicate-call rejection, unresolved
reservations carried across months and explicit overrun reporting. The admin
preview shows held/remaining amounts. The reservation and one-use claim can be
injected into the isolated gateway but are not wired to live calls and
cannot establish a provider-cost ceiling: a future gateway must establish and
enforce a defensible upper bound including all provider charges, and handle
hang-up and failed settlement. Concurrent transactions have only been tested
with mocks, not PostgreSQL. Unresolved reservations remain held until
reconciled. The stable hash key and pseudonymous ledger records require a
reviewed key-rotation, privacy and retention policy before activation.

Prepared a **not applied** migration for preview settings and consented call
records. The admin preview can save business text, duration, illustrative
budget and rate, and retention settings; list unexpired records with estimated
monthly totals; and manually delete records or expired data. It cannot enable
calls, enforce budgets or duration, send notifications, or automatically
delete expired records. A preview-only storage helper requires separate
timestamped record, summary and callback consents, pseudonymizes call IDs with a
server secret, and rejects duplicate call IDs via a database unique constraint.
No live call writes to it. Lowered retention hides records immediately and the
manual purge includes them; cost totals exclude expired/deleted records and
are not provider invoices or a spend ledger.

The admin storage endpoints are disabled by default, unavailable in production,
and require an administrator plus `VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY`
in preview/development. The writer also requires a private 64-hex-character
`VOICE_RECEPTIONIST_CALL_HASH_KEY`. Neither setting was enabled or populated.
Only use an isolated non-production database and fictional data for future
tests. Schema validation, generated SQL inspection and mocked API/UI tests
passed, but the migration and database operations have **not** been executed
against PostgreSQL. Before production, obtain explicit schema approval, verify
backup and migration history, test the exact migration and retention behavior
in isolation, implement automatic deletion and live-call spend enforcement,
and complete all telephone safety requirements below.

## Telephone audio protocol foundation

Added a disconnected Twilio Media Streams / OpenAI Realtime protocol bridge.
It translates simulated mu-law input and output, verifies stream identifiers,
event order and confirmed session configuration, bounds buffering, and clears
and truncates interrupted responses using acknowledged playback markers,
including audio that arrives after an early interruption. It
uses the existing receptionist prompt and configures no account-action tools.
The host must authenticate provider connections, obtain consent and reserve
spending before opening a model socket. Focused protocol tests use synthetic
audio only; no provider socket, call or paid request was opened.

This is not yet a callable service: the gateway factory is not deployed, and
no verified hard hang-up, callback queue, account handoff, automatic retention
or production activation exists. Real provider compatibility, interruption
timing and full call behavior require isolated integration testing after
approval. The protocol bridge alone does not enforce the call duration or
budget and must not be used to activate calls.

## Assistant browser voice preview

The existing unified assistant has optional turn-by-turn browser dictation and
user-initiated read-aloud. The `NEXT_PUBLIC_ASSISTANT_BROWSER_VOICE_ENABLED`
build-time flag must explicitly be `true`; it is unset by default and has not
been enabled in production. Starting the microphone is an explicit user action
after a notice that the browser's speech provider may process audio. Recognized
text goes into the existing input for review, never sends automatically, and
uses the existing authentication, credit and job-approval flow when sent.
Replies are read only when requested. Closing the assistant, changing
authentication sessions or unmounting stops active browser speech. This is a
browser preview, not telephone support, continuous conversation or an always-on
receptionist; browser support and third-party speech processing vary.
Focused browser-mock tests covered opt-in, transcription without sending,
read-aloud, permission errors, size limits and cleanup; source TypeScript
validation passed. No real microphone, telephony provider or AI request was used.

## Paused increment — voice receptionist offline foundation

Continued from `90e6945` on `development/unified-quote-assistant`. Existing
browser speech recognition, the unified assistant prompt, structured job-draft
parser and navigation intent classifiers were inspected and reused. Browser
dictation is not an inbound telephone service.

Added an administrator-authenticated, browser-local preparation sandbox.
It is linked from the admin dashboard in local development, is directly
available at `/admin/voice-receptionist` in preview, and returns 404 in
Production. It classifies fictional requests
through the existing assistant navigation, validates separately consented
fictional callback requests and summaries, and calculates an illustrative
maximum call cost from manually supplied USD microdollar rates and limits.
Nothing in the sandbox is stored, sent, scheduled or charged, and inputs must never be
real customer data. The telephone-oriented assistant prompt wraps the existing
unified prompt and explicitly prohibits unverified account access, job
publishing, appointments and payments. The existing assistant parser validates
homeowner drafts for future review; no draft is saved or submitted. A single
disconnected Twilio form-signature adapter now uses the official Twilio SDK
for SHA-1 or SHA-256 verification; it has no public webhook and cannot receive
calls. The SDK requires Node.js 20 or newer. Offline signature tests do not
replace independent provider integration testing.

**This is preparation, not a 24/7 receptionist.** No telephone number,
provider connection, realtime media host, telephone speech synthesis, telephone model session, call
processing, customer authentication, human handoff, live call record, notification,
automatic retention, or enforceable budget and duration limit has been
connected. The sandbox's cost calculator is not a
budget or cost ledger. No live feature flag can enable this foundation. Before
activation, implement and independently verify signed provider webhooks and
stream authentication using the provider's official SDK, replay/idempotency
and call lifecycle handling, a reliable bidirectional media host, hard
concurrent monetary reservations and hang-up limits, explicit Canadian privacy
and recording-consent guidance, an authenticated account handoff, explicit
action confirmation, an authorized support queue, deletion/retention controls,
and isolated end-to-end testing. Obtain owner approval before any number,
provider charge, production schema or production activation.

### Provider evaluation (public list prices, checked 2026-12-12)

- [Twilio Canada voice](https://www.twilio.com/en-us/voice/pricing/ca) lists a
  local number at $1.15/month, local inbound calls at $0.0085/minute, and
  [bidirectional Media Streams](https://www.twilio.com/docs/voice/media-streams)
  at $0.0044/minute. Streaming needs a secure WebSocket service and signed
  requests. These are separate from AI, tax and other service charges; verify
  billing currency, Canadian availability, region and the account-specific
  quote. Media Streams documentation lists the US as its default region.
- [Telnyx Canada](https://telnyx.com/phone-numbers/canada) advertises local
  numbers from $1/month and Canadian inbound calling.
  [Telnyx Voice API](https://telnyx.com/pricing/voice-api) lists $0.002/minute
  plus the applicable SIP trunk rate and $0.0035/minute for media streaming.
  Its published rates are USD; Canadian route rates, taxes and actual area-code
  inventory require confirmation. Telnyx supports signed bidirectional
  [media streams](https://developers.telnyx.com/docs/voice/programmable-voice/media-streaming).
- [OpenAI Realtime](https://developers.openai.com/api/docs/guides/realtime)
  supports speech-to-speech over WebSocket/WebRTC.
  [GPT-Realtime-2.1](https://developers.openai.com/api/docs/models/gpt-realtime-2.1)
  lists audio input/output at $32/$64 per million tokens, plus text costs. These
  rates are not a per-call quote: actual usage, transport, exchange rates and
  taxes vary. No provider has been selected or activated. Compare verified
  Canadian pricing, service reliability, privacy/residency and full operating
  cost before selection; no claim of a guaranteed SLA has been verified.

Focused `voice-receptionist.test.ts`, `voice-receptionist-admin.test.ts`,
`voice-receptionist-ui.test.ts`, `ai-assistant-validation.test.ts`, and
`contractor-office-assistant.test.ts` passed. The browser test uses a fictional
offline page and verifies no network requests. Source-only TypeScript validation
passed with generated `.next/types` excluded. The unrelated marketplace test
edit and recovery checkout remain untouched.

## Current continuation — prepaid AI credits

Continued on `development/unified-quote-assistant` from `53e3138`. The existing
wallets, Stripe integration/webhook, usage ledger, credit approval,
reservation/refund flow, unified assistant and Revenue Management Centre
remain authoritative.

Added a one-time AI-only purchase control to the existing contractor credits
page. It is returned only when both the universal-credit purchase and
contractor AI-spending gates and the contractor's explicit purchased-credit
fallback permission are enabled; the checkout API independently enforces those
gates, requires explicit purchase consent, validates the AI-only allocation,
and uses the client request UUID as Stripe's idempotency key.
Stripe dynamic payment methods are used. The existing webhook remains
responsible for paid-session fulfillment. Existing proposed CAD package values
remain unapproved, and no feature flags, payment configuration or billing
activation were changed.

Routine contractor assistant text requests now select the cheaper of the
configured routine/advanced models by recorded provider rates. Photo requests,
draft-quote context and clearly complex renovation prompts use the advanced
model. Requests fail closed if the selected model has no matching complete
meter configuration; reservations, estimates, settlement and the recorded
model stay aligned.

The Revenue Management Centre now supports up to eight package sizes per
scenario and displays each illustrative CAD provider-cost and minimum-price
recommendation. FX, margin, processor fees and overhead must be explicitly
entered; no result is saved or activated. These provider costs use configured
token rates, not provider invoices. Actual CAD revenue attribution and audited
profit margins remain unavailable.

Already present and reused: separate AI/lead balances, balance and transaction
history, maximum-credit previews, explicit AI spending authorization,
idempotent usage reservations, failed-operation credit release and admin
usage/cost reporting. Introductory AI credits are configurable in the existing
trial proposal, but trials remain disabled because identity verification,
legacy reconciliation and one-trial-per-business safeguards are incomplete.

Focused validation passed:

- `.\node_modules\.bin\tsx.cmd scripts\contractor-ai-model-routing.test.ts`
- `.\node_modules\.bin\tsx.cmd scripts\universal-ai-credit-checkout-api.test.ts`
- `.\node_modules\.bin\tsx.cmd scripts\contractor-ai-credit-history-api.test.ts`
- `.\node_modules\.bin\tsx.cmd scripts\contractor-ai-economics.test.ts`
- `.\node_modules\.bin\tsx.cmd scripts\contractor-ai-economics-api.test.ts`
- `.\node_modules\.bin\tsx.cmd scripts\contractor-ai-economics-ui.test.ts`
- `.\node_modules\.bin\tsx.cmd scripts\ai-credit-meter.test.ts`
- `.\node_modules\.bin\tsx.cmd scripts\ai-credit-release.test.ts`
- `.\node_modules\.bin\tsx.cmd scripts\contractor-assistant-recovery.test.ts`
- `.\node_modules\.bin\tsx.cmd scripts\contractor-ai-credit-reconciliation.test.ts`
- `.\node_modules\.bin\tsx.cmd scripts\ai-assistant-validation.test.ts`

Source-only TypeScript validation passed for 1,230 files. Standard
`tsc --noEmit` still reports only the pre-existing stale `.next/types`
optional-request errors for contractor appointments and customers. No
production migration, billing/AI activation, external communication or paid
action occurred. Preserve the unrelated
`scripts\marketplace-test-isolation.test.ts` modification and recovery checkout.

## Previous increment — Contractor Virtual Office material pricing

Continued on `development/unified-quote-assistant` from `4d5c68f`. The existing
CRM, customer inquiries, appointment calendar, quote workspace, follow-ups,
finance/receipt tracking, profitability reporting and AI AutoPilot are reused;
no duplicate office or quote implementation was introduced.

The genuine gap was saved contractor-configured material pricing. Added a
private catalog of up to 50 CAD customer unit prices, a free local quantity
calculator, and configured material lines in the existing task-approved
preliminary quote workflow. The AI receives rates only in the estimate input,
may select only known rate IDs and quantities, and the result is stored as a
private draft with existing labour/material cost fields and `QuoteItem` lines.
The contractor must approve the maximum prepaid-credit charge before model
generation and review the draft before sharing. Catalog changes advance the
existing settings revision so pending estimate requests cannot use stale
rates. Manual configuration and calculations use no subscription or AI
credits.

Added [the material-rate SQL proposal](./proposals/contractor-autopilot-material-rates.sql);
it is unapplied. Keep `CONTRACTOR_AUTOPILOT_MATERIAL_RATES_ENABLED` and
`CONTRACTOR_AUTOPILOT_MATERIAL_RATES_DATABASE_READY` off until the exact schema
is reviewed and approved, migration history/recovery are verified, and the
target database is confirmed. Existing AutoPilot, estimate-approval, prepaid
credit and spending gates remain independently required for AI estimates.
No production migration, billing change, paid-AI activation or external
communication was performed.

Focused validation:

- `npx.cmd tsx scripts\contractor-material-rates-policy.test.ts`
- `npx.cmd tsx scripts\contractor-autopilot-material-rates-route.test.ts`
- `npx.cmd tsx scripts\contractor-ai-task-approvals-policy.test.ts`
- `npx.cmd tsx scripts\autopilot-estimate-queue.test.ts`
- `npx.cmd tsx scripts\contractor-estimate-recovery.test.ts`
- `npx.cmd tsx scripts\autopilot-estimate-settings-ui.test.ts`
- `npx.cmd prisma validate` and `npx.cmd prisma generate` with a local
  validation-only URL; no database connection or migration was used.

The standard `npx.cmd tsc --noEmit --pretty false` reports only the known stale
`.next/types` optional-request errors in contractor appointments and customers;
the new source errors found during implementation were fixed. Source-only
TypeScript validation passed for 1,226 project files after excluding those
stale generated types. Preserve the unrelated
`scripts\marketplace-test-isolation.test.ts` modification and the existing
recovery checkout. Commit and push this increment to the development branch,
then stop; do not start another feature.

## Previous increment — unified assistant navigation

This increment is on `development/unified-quote-assistant`, based on `live` at
`b1aaa5c`. The existing `AIAssistantPopup`, `/api/ai/assistant` and assistant
navigation helpers remain authoritative; no parallel assistant or workflow
was created.

The popup now provides free, no-model routes for homeowner estimator access,
contractor discovery, job posting, quote comparison, estimates and Saved
Projects, plus contractor Virtual Office, profile/categories, jobs, quotes,
customers, appointments, finances/receipts and AutoPilot. Recognized
navigation is handled before model requests and contractor credit
confirmations. Requests with attached photos continue through the existing
photo-aware path instead of being silently treated as navigation. The API's
existing role-specific prompt now covers quote comparison, homeowner budget
limits, Virtual Office, and the difference between manually recorded financial
amounts and received revenue. Manual navigation does not spend AI credits;
model-powered contractor requests retain existing prepaid-credit approval and
feature gates.

Focused validation passed:

- `.\node_modules\.bin\tsx.cmd scripts\ai-assistant-validation.test.ts`
- `.\node_modules\.bin\tsx.cmd scripts\assistant-visualizer-integration.test.ts`
- `.\node_modules\.bin\tsx.cmd scripts\contractor-office-assistant.test.ts`
- TypeScript project validation passed for 1,223 source files when excluding
  stale generated `.next/types`.

The standard `npm.cmd run typecheck` remains blocked by pre-existing generated
route types for optional `GET(request?: Request)` parameters in the contractor
appointments and customers routes. Those unrelated handlers were not changed.
No database migration, production deployment, billing activation, paid-AI
activation or external communication was performed. The production-restoration
review branch and existing recovery checkout remain untouched. Preserve the
uncommitted `scripts\marketplace-test-isolation.test.ts` modification.

Renovation Passport and advanced multiple-property expansion remain
**deferred, not cancelled**. The next increment was Contractor Virtual Office
and AI AutoPilot, now documented at the top of this handoff.

## Live continuation — private project completion

The private completion increment continues from the verified `live` starting
commit `57ac1b5`. It extends contractor-owned `SavedProject` records and the
existing private-customer CRM; it does not replace marketplace job completion,
milestone confirmations, project management or reviews.

Contractors can request customer confirmation with a completed-on date and
optional notes, then manually share an expiring one-use link. A private
customer can confirm or request remaining work with required deficiency notes.
Each request and response remains in that project's completion history. The
token is stored only as a hash, is scoped to the project's contractor/customer
and saved project/customer versions, expires after 24 hours, and is invalidated
by revocation or a fresh UUIDv4 activation epoch. A database uniqueness guard
allows only one pending request per project and retains the lock after final
confirmation; deficiency responses and withdrawals release it for a follow-up
request. The response is an atomic single-use update. The link does not verify
identity, send a message, authorize payment or create review eligibility. No AI
or paid service is used.

The existing homeowner marketplace completion path remains unchanged. When a
homeowner has linked an owned Saved Project to a property, the Renovation
Passport history view now also displays the date from the homeowner-confirmed
marketplace job; this is read-only and does not infer a cost. Private contractor
projects remain private and are not written into a homeowner's property record
from an identity-unverified bearer link. An owner-authorized bridge for private
project completions to homeowner property history remains outstanding.

Focused validation:

- `.\node_modules\.bin\tsx.cmd scripts\contractor-private-project-completions.test.ts`
- `.\node_modules\.bin\tsx.cmd scripts\homeowner-property-history-ui.test.ts`
- `.\node_modules\.bin\tsc.cmd --noEmit`
- `.\node_modules\.bin\prisma.cmd validate` with a temporary local validation-only
  `DATABASE_URL`; Prisma Client was regenerated locally.

The feature remains disabled. The new
`docs/proposals/contractor-private-project-completions.sql` is unapplied and
requires explicit approval and migration/recovery review. Activation also
requires the existing CRM/private-project gates, the new completion enabled and
database-ready flags, verified distributed rate limiting for management and
public endpoints, and a fresh
`CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_LINK_EPOCH` UUIDv4. Global-script
exposure, real PostgreSQL concurrency and production behavior remain
unverified. No production migration, billing change, paid AI action or
automatic external communication was performed. Preserve the unrelated
`scripts\marketplace-test-isolation.test.ts` modification.

## Live continuation — 2026-12-11

The existing private contractor milestone customer-confirmation feature was
completed in code commit `396e90c` on `live`. The original local
`checkpoint/private-milestone-confirmation-wip` branch remains an unchanged
recovery copy; its eight-file patch was reconciled into `live` once, not
re-applied from the duplicate dirty files. The pre-existing
`scripts\marketplace-test-isolation.test.ts` edit remains uncommitted and was
not included. The separate `C:\Users\quote\QuoteXbert` recovery checkout was
not modified.

The contractor can manually issue a single-use link for a completed milestone
in their own private customer project. Link creation is owner-scoped; tokens
are random, stored as hashes and expire after 24 hours. Milestone, project or
customer changes invalidate a link; contractors can revoke it; duplicate
issuance is blocked while a current link or confirmation exists; and
confirmation uses an atomic one-use update. A per-activation UUIDv4 epoch
invalidates outstanding links across a disable/re-enable cycle when rotated.
The confirmation page clears the URL fragment before its preview request and
retains it across Strict Mode effect replay. The route is no-index, no-referrer
and no-store and omits third-party tracking and Clerk scripts. Anyone holding
the bearer link can confirm; it does not verify identity, send an external
message, close a job or authorize payment.

Focused validation passed:

- `.\node_modules\.bin\tsx.cmd scripts\private-contractor-milestone-confirmation.test.ts`
- `npm.cmd run typecheck`

Prisma Client was regenerated for the additive schema field; no database
migration or production change was applied. Keep the feature off until the
proposed SQL is reviewed and separately approved for the target database,
existing contractor CRM/private-project/timeline gates are ready, and
distributed rate limiting is verified for both authenticated link management
and public preview/confirm requests. Set
`CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_RATE_LIMIT_READY=true` only after
that protection exists. Set a fresh UUIDv4
`CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_LINK_EPOCH` for each activation and
never reuse a prior value. The actual database concurrency and production rate
limiter remain unverified. No paid AI, billing, external communications or
other feature work was started.

At the milestone-confirmation stop, the next step was **not another feature**:
obtain approval for production activation requirements only if desired. The
subsequent private change-order increment is documented below. Preserve the
unrelated marketplace test edit until separately reviewed.

## Private contractor project change orders — current release

Continued from `5077561` on the authoritative `live` worktree. The private
contractor workflow extends the existing marketplace `JobChangeOrder` model
and shared change-order component; it does not add a competing change-order
system. Requests capture scope, signed project-price changes, estimated
materials and labour costs, and signed timeline-day changes. The contractor
can review the history inside each existing private project, manually create
and revoke customer links, and withdraw pending requests. Only a holder of a
valid link can approve or reject.

Review links are random bearers stored as hashes, expire after 24 hours, are
single-use, block duplicate active issuance, and are invalidated by private
project/customer edits or rotating a UUIDv4 epoch. Links are not identity
verification. Customer decisions record approval/rejection and time only; they
do not amend a contract or quote, authorize payment, or record revenue. No
messages are sent. Manual project and change-order workflows are free and do
not use AI credits.

The existing private finance screen separately displays customer-approved
change-order price adjustments and actual, manually recorded revenue; approved
adjustments with unspecified prices are flagged as an incomplete subtotal.
The existing quoted value remains a planning number, not a signed contract or
received revenue.

Focused validation passed:

- `npx.cmd tsx scripts/job-change-orders.test.ts`
- `npx.cmd tsx scripts/job-change-orders-ui.test.ts`
- `npx.cmd tsx scripts/private-project-change-orders.test.ts`
- `npx.cmd tsx scripts/private-project-change-orders-ui.test.ts`
- `npx.cmd tsx scripts/contractor-private-project-finances-ui.test.ts`
- `npx.cmd tsc --noEmit`
- `npx.cmd prisma validate` with a temporary local validation-only
  `DATABASE_URL`; Prisma Client was regenerated locally.

No migration, production setting, billing change, paid AI action or external
communication was applied. Both the base
`docs/proposals/job-change-orders.sql` and dependent
`docs/proposals/private-project-job-change-orders.sql` remain proposals only.
Keep the feature off until both schema proposals have explicit approval and
review, recovery is verified, distributed rate limiting is in place, all
database-ready flags are accurate, and a fresh
`CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_LINK_EPOCH` UUIDv4 is set. Real
PostgreSQL concurrency and production activation remain unverified.

The pre-existing unstaged `scripts\marketplace-test-isolation.test.ts` change
was preserved and is not part of this release. The separate recovery checkout
was not modified. Stop here; do not begin another feature.

## Overnight shutdown — 2026-12-10

**Stop point:** verified development was pushed to `live` through `c50690d`;
this handoff and the master roadmap are the subsequent checkpoint change.
No new feature was completed during shutdown. The complete list of today's
commits can be reproduced from the release history with
`git log --since="2026-12-10 00:00:00 -0500" --oneline live`.

Today's completed, locally verified increments, subject to their existing
default-off gates and production limitations, include:

- Responsive image variants, eligible compression and content image use;
  Amazon catalogue recommendations, curated guides, reporting/API preparation
  and connected editorial scheduling and approval.
- Contractor conversations and the private Virtual Office: customer CRM,
  inquiry links and consent, notes and follow-ups, calendar and appointment
  confirmations, private projects, receipt handling, finance and profit
  summaries, and no-model assistant guidance.
- Existing AI-credit integration for approved model-powered office actions,
  cost scenarios, reservation and recovery, receipt suggestions, metered quote
  drafts and AutoPilot approval, service-area and manual-takeover controls.
  Final pricing and paid activation were not approved.
- Project and Passport foundations: homeowner and contractor timelines,
  assigned-job links, shared milestones and change requests, progress photos
  with homeowner-controlled sharing and contractor upload permission,
  owner-controlled properties and history, classified costs, project-linked
  records, private documents and file cleanup, assistant navigation, and a
  partial owner-only JSON property summary export.

These are not blanket claims that the features are enabled, production-tested,
or complete. The [master roadmap](./QUOTEXBERT-MASTER-ROADMAP.md) contains the
individual classifications, limitations, proposals and remaining checklist.
Focused mocked checks and TypeScript were run during development; real
production, PostgreSQL concurrency, external providers and private storage
remain unverified where stated in the roadmap. Proposed SQL was not applied.

**Unfinished work:** private contractor milestone confirmation links are WIP
only. Their eight changed/new files are saved in local branch
`checkpoint/private-milestone-confirmation-wip` at `4a81388`, parent `c50690d`,
and also remain uncommitted in `C:\Users\quote\QuoteXbert-ai-qa`. This branch
was intentionally not pushed or deployed; it is a local recovery copy, not a
verified release. `npm.cmd run typecheck` passed at shutdown, but focused
feature tests and review were not run. The separate pre-existing change to
`scripts\marketplace-test-isolation.test.ts` remains uncommitted and was not
included in the WIP branch or otherwise changed.

**Exact continuation:** work in `C:\Users\quote\QuoteXbert-ai-qa`, first inspect
`git status` and the local WIP branch without overwriting existing changes.
Resume the milestone link only after checking existing code and roadmap:
complete focused ownership, expiration, one-use, revocation, stale-version,
failure and UI tests; investigate Strict Mode fragment handling, third-party
script exposure, real distributed rate limiting and outstanding links across
gate disable/re-enable. A bearer link does not verify a customer's identity.
Review the proposed SQL and concurrency behavior; do not activate or migrate
without separate approval. Update the roadmap after a verified increment.

Remaining priorities include contractor-private change requests and completion
coverage, the complete owner-controlled and portable Renovation Passport,
remaining cross-party project workflows and assistant guidance. The earlier
image, Amazon and content limitations are deferred rather than finished;
unapproved AI pricing, paid generation, live billing, automatic external
communications, storage spending and production migrations remain disabled.
The master roadmap also retains the other outstanding development batches.
After the project/Passport phase is genuinely complete, continue with the next
missing roadmap feature rather than duplicating existing systems.

## Contractor Virtual Office — private customer increment

Private customer self-confirmation can optionally create an in-app contractor
alert behind default-off
`CONTRACTOR_CUSTOMER_CONFIRMATION_NOTIFICATIONS_ENABLED`. The generic alert
contains no customer details and is written transactionally with the
confirmation; it sends no external message. The calendar still requires a
refresh. Focused mocked API checks and TypeScript passed; real transaction
behavior and production remain unverified.

The existing job and private-project finance screens compare planned and
recorded costs by category. Missing amounts are shown as not entered, and
differences are labelled as recorded so far rather than final profit.
Focused mocked-browser/API checks and TypeScript passed; production is
unverified. No gates, accounting data or automatic communications changed.

The existing assistant offers signed-in contractors explicit no-AI navigation
guidance for customers, the appointment calendar, finances and AutoPilot
settings. Shortcuts provide links rather than navigating automatically or
accessing private records. Attached photos retain the normal AI and credit
confirmation path. Destinations still require their existing gates. Focused
mocked assistant checks and TypeScript passed; production is unverified.

Receipt removal is prepared for registered job and private-project photos
behind default-off `CONTRACTOR_RECEIPT_REMOVAL_ENABLED`, applicable receipt
gates and reconciliation gates. It detaches the receipt transactionally and
queues the registry object for existing reconciliation, without deleting the
expense. Cleanup is unscheduled and physical deletion is not immediate or
guaranteed; unregistered legacy photos are rejected. The existing tombstone
retention limitation remains. Focused mocked API/browser, reconciliation and
TypeScript checks passed; real database locking, storage and production are
unverified. Do not enable before retention policy, cleanup operations and
recovery are approved and verified.

The existing private-project labor calculator can also add manually entered
materials, subcontractor and other selling charges to a preliminary subtotal.
It adds no tax or markup, does not create expense entries or quote documents,
and does not save until explicitly reviewed and saved. Planned costs must be
entered separately. Focused mocked-browser, existing rate-policy and
TypeScript checks passed; production is unverified. No AI, communication,
billing or feature gates changed.

The private CRM list and calendar customer selector load 100 customers at a
time with an owner-validated cursor. Saving or refreshing reloads the first
page; concurrent edits can change ordering, so a page reload may be needed to
see records that move before the cursor. A deleted or inaccessible cursor
requires a reload. Focused mocked API/browser checks and TypeScript passed;
real database pagination and production remain unverified. No gates changed.

Per-conversation AutoPilot takeover is prepared behind the existing AutoPilot
database gates and default-off `CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_ENABLED`
and `CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_DATABASE_READY`; preview also
requires isolated-preview and
`CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_PREVIEW_ENABLED` gates. The contractor
can pause or allow AutoPilot in an existing conversation; the runner checks
before generation and locks pause state before committing a draft or reply.
A response committed before takeover may still appear, and an in-flight
provider request may already have incurred costs. This control sends no
message and enables no AI or spending. The
[SQL proposal](./proposals/contractor-autopilot-conversation-pauses.sql) is
unapplied. Disable global AutoPilot before disabling the takeover gate, since
the runner otherwise preserves legacy behavior and ignores stored pauses.
Focused mocked API/runner and browser checks, Prisma validation and TypeScript
passed; real database locking, concurrency and production are unverified.
Production schema changes require explicit approval, migration-history review
and a verified recovery point.
An explicit Ontario service-city allowlist is now prepared for AutoPilot.
Unlisted, unknown and non-Ontario project locations hand off before
generation when the separate default-off service-area gates are enabled;
the runner rechecks the list and location before committing output. The
profile radius remains informational and is not a distance calculation.
`CONTRACTOR_AUTOPILOT_SERVICE_AREAS_ENABLED` and
`CONTRACTOR_AUTOPILOT_SERVICE_AREAS_DATABASE_READY`, existing AutoPilot
database gates, and isolated-preview gates outside production are required.
The [SQL proposal](./proposals/contractor-autopilot-service-areas.sql) is
unapplied. Disable global AutoPilot before disabling this gate, because legacy
behavior does not enforce the list. Mocked API/runner and browser checks,
Prisma validation and TypeScript passed; real database concurrency and
production remain unverified. No AI or outgoing communication was enabled.

One-use 24-hour inquiry links are prepared in the existing private CRM.
Contractors can create up to 10 links per rolling day, share them manually and
revoke unused links. A consenting customer submits contact details and a
message into a new external CRM record; there is no provider integration,
deduplication or automatic customer message. Optional in-app contractor
alerts are prepared behind default-off
`CONTRACTOR_CUSTOMER_INQUIRY_NOTIFICATIONS_ENABLED`; they contain no customer
details and are created in the same transaction without email or external
messages. Focused mocked API checks passed; real transaction behavior and
production remain unverified. Token hashes are stored;
the browser removes the bearer token from the URL after opening. The CRM
gates and default-off `CONTRACTOR_CUSTOMER_INQUIRIES_ENABLED`,
`CONTRACTOR_CUSTOMER_INQUIRIES_DATABASE_READY` and
`CONTRACTOR_CUSTOMER_INQUIRIES_RATE_LIMIT_READY` gates are required, as is
the new default-off `CONTRACTOR_CUSTOMER_INQUIRIES_CONSENT_DATABASE_READY`.
The [SQL proposal](./proposals/contractor-customer-inquiry-links.sql) is
unapplied. The rate-limit readiness flag does not implement rate limiting.
Before enabling, implement and verify distributed public endpoint abuse
protection, review privacy/consent and third-party script access to URL
fragments, and implement link-record retention. A proposed customer schema
extension records server time and consent version transactionally on the new
record; version `inquiry-share-v1` is “I agree to share these details with the
contractor for this inquiry.” It is not identity verification or marketing
consent. The owning contractor can see the recorded time and known wording
when the consent database-readiness flag is on; unknown wording is not
inferred. Existing tables need the
unapplied [consent upgrade](./proposals/contractor-customer-inquiry-consent-upgrade.sql).
Focused mocked API/browser checks, Prisma validation/generation and TypeScript
passed; real database transactions, concurrency and production are unverified.
Production schema changes require explicit approval, migration-history review
and a verified recovery point.

The existing interactive contractor assistant now has guidance for one-use
inquiry links, quote follow-ups, rescheduling and receipt details. It
does not check feature availability, access private records or perform these
actions. Its private-project guidance distinguishes planning values from quote
documents and received revenue, and describes optional contractor-only in-app
follow-up reminders. The guidance does not enable AI or any office feature.

Quote-specific follow-up dates and notes and a manually checked dashboard
queue are prepared behind the default-off `CONTRACTOR_QUOTE_FOLLOWUPS_ENABLED`
and `CONTRACTOR_QUOTE_FOLLOWUPS_DATABASE_READY` flags and the CRM gates.
The queue shows up to 20 overdue or seven-day items and omits private notes.
Separately gated scheduled in-app contractor reminders are prepared in the
existing daily follow-up cron, limited to 100 due items per run. They send no
customer messages or email. `CONTRACTOR_QUOTE_FOLLOWUP_REMINDERS_ENABLED`
and `CONTRACTOR_QUOTE_FOLLOWUP_REMINDERS_DATABASE_READY` remain off.
The [SQL proposal](./proposals/contractor-quote-follow-ups.sql) is unapplied;
an existing isolated table based on the older proposal needs the
[review-only upgrade](./proposals/contractor-quote-follow-up-reminders-upgrade.sql).
Focused mocked API, reminder and browser checks, the targeted existing cron
test, Prisma validation and TypeScript passed; real cron delivery, database,
concurrency and production are unverified. The broader existing cron
authorization test fails on an unrelated expected scheduled-route list.
Production schema changes require explicit approval, migration-history review
and a verified recovery point.

Private customer follow-up notifications are prepared in the existing daily
cron behind the CRM gates and default-off
`CONTRACTOR_CUSTOMER_FOLLOWUP_REMINDERS_ENABLED` and
`CONTRACTOR_CUSTOMER_FOLLOWUP_REMINDERS_DATABASE_READY`. At most 100 due new
or active customer follow-ups are processed per run, with an atomic claim and
in-app notification; no customer message or email is sent. The reminder text
contains no customer name, contact details or notes. A timestamp already
reminded is not re-sent if moved away and then back to that same timestamp.
The [customer proposal](./proposals/contractor-customers.sql) and
[older-table upgrade](./proposals/contractor-customer-follow-up-reminders-upgrade.sql)
are review-only and unapplied. Focused mocked tests, Prisma validation and
TypeScript passed; actual cron delivery, database concurrency and production
are unverified. Production schema changes require explicit approval,
migration-history review and a verified recovery point.

The default-off external inquiry form can collect optional trade, project
municipality and preferred timing into the existing private customer notes.
These are customer-supplied and are not automatically verified or matched.
The existing inquiry gates, including the operator-only rate-limit readiness
flag, remain unchanged; distributed rate limiting and consent/retention review
remain prerequisites. Focused mocked API/browser checks and TypeScript passed;
production is unverified.

Private customer note history is prepared in the existing CRM behind the CRM
gates and default-off `CONTRACTOR_CUSTOMER_NOTES_ENABLED` and
`CONTRACTOR_CUSTOMER_NOTES_DATABASE_READY`. Dated notes are separate from the
editable customer summary; contractors can add and delete them privately.
History loads 100 notes at a time, newest first. The
[SQL proposal](./proposals/contractor-customer-notes.sql) is unapplied and
deletes note history when the customer is deleted. Focused mocked API/browser
checks, Prisma validation and TypeScript passed; real database locking,
cascades and production are unverified. Production schema changes require
explicit approval, migration-history review and a verified recovery point.

Private customer projects reuse the existing saved-project model and are
prepared behind the CRM gates and default-off
`CONTRACTOR_CUSTOMER_PROJECTS_ENABLED` and
`CONTRACTOR_CUSTOMER_PROJECTS_DATABASE_READY`. Contractors can create, edit
and archive private customer project descriptions; they are not job-board
posts. Photos and quote documents do not yet link to these projects.
The [SQL proposal](./proposals/contractor-private-saved-projects.sql)
is unapplied and changes the existing saved-project ownership schema; its
constraints enforce a single owner and prevent publication. Existing homeowner
queries omit the new column before the upgrade. Focused mocked API/browser,
homeowner access checks, Prisma validation and TypeScript passed; actual SQL
execution, real database behavior and production remain unverified. Production
schema changes require explicit approval, migration-history review and a
verified recovery point.

Private customer appointments can optionally link to the same customer's
private project behind the existing appointment and project gates plus
default-off `CONTRACTOR_CUSTOMER_PROJECT_APPOINTMENTS_ENABLED` and
`CONTRACTOR_CUSTOMER_PROJECT_APPOINTMENTS_DATABASE_READY`. The calendar shows
the project title; rescheduling retains the link and sends no message. The
[SQL proposal](./proposals/contractor-private-project-appointments.sql) is
unapplied and sets the link to null if the project is deleted. The API
enforces same-customer ownership and rejects inconsistent stored links; the
foreign key alone does not enforce that cross-customer invariant. Focused
mocked API/browser, confirmation and conflict checks, Prisma validation and
TypeScript passed; real database concurrency and production remain unverified.
Production schema changes require explicit approval, migration-history review
and a verified recovery point.

The shared contractor calendar requests upcoming appointments for the
selected device-time month rather than only the earliest 100 across all
months. A month loads 100 entries at a time across both appointment sources;
counts cover loaded entries and a refresh after edits returns to the first
page. Concurrent changes before the cursor require a refresh. Focused mocked
API/browser and TypeScript checks passed, but real database behavior and
production are unverified. No schema change or flag activation was required.

Private customer project finances reuse the same financial-entry model and
finance screen behind the existing CRM, project and finance gates plus
default-off `CONTRACTOR_CUSTOMER_PROJECT_FINANCES_ENABLED` and
`CONTRACTOR_CUSTOMER_PROJECT_FINANCES_DATABASE_READY`. Manual quoted values
are planning numbers, not quote documents or received revenue; the screen
separates estimated profit from profit based on recorded revenue and expenses.
When AutoPilot settings and a saved hourly rate are available, contractors can
manually calculate labour from entered hours and the existing minimum callout.
The new contractor-owned material-rate catalog can add priced quantities to
that free planning subtotal; additional charges, taxes and markup remain
separate. Applying the subtotal only fills the planning-value form; a separate
save is required, and no AI, credits or customer communication are involved.
The material catalog is gated by its unapplied SQL proposal and separate
database/feature flags.
Private-project receipt photos reuse the existing private upload and local
suggestion workflow but remain disabled behind the receipt gate and default-off
`CONTRACTOR_CUSTOMER_PROJECT_RECEIPTS_ENABLED` and
`CONTRACTOR_CUSTOMER_PROJECT_RECEIPTS_RETENTION_READY` flags. The readiness
flag alone is not a retention implementation: the registry and reconciler
described below remain unverified and require retention-policy approval.
A separate [review-only proposal](./proposals/contractor-private-project-receipts.sql)
would remove the receipt constraint; it has not been applied. The
[SQL proposal](./proposals/contractor-private-project-finances.sql) and its
prerequisite proposals are unapplied; the proposed constraints require one
job or project per entry and initially forbid receipts on private project entries.
Focused mocked API/browser and existing finance tests, Prisma validation and
TypeScript passed; actual SQL execution, real database behavior and production
are unverified. Production schema changes require explicit approval,
migration-history review and a verified recovery point.

Manual private financial entries are prepared behind default-off
`CONTRACTOR_FINANCES_ENABLED` and `CONTRACTOR_FINANCES_DATABASE_READY`
flags, with isolated preview gates outside production. Existing accepted jobs
link to manual revenue and categorized expenses for currently assigned,
non-seeded jobs. Amounts are integer CAD cents; the display distinguishes
recorded-only profit from complete profit and does not infer revenue from quotes.
Contractors can confirm deletion of entries without receipt photos; deleting an
entry with a receipt remains unavailable until safe storage deletion and
retention are implemented. The delete is scoped to the currently assigned,
non-seeded job and rechecks that no receipt is attached. Focused mocked API
and browser tests and TypeScript passed; real database concurrency and
production remain unverified. No schema change is required for deletion.
Up to 10 existing matching quote values are displayed separately with status
and version. Planned costs are kept separate from actual entries; the user may
select a quote to calculate a planning estimate. No quote is automatically
selected. An optionally saved planning-quote selection is prepared behind
default-off `CONTRACTOR_FINANCE_QUOTES_ENABLED` and
`CONTRACTOR_FINANCE_QUOTES_DATABASE_READY` flags and the finance gates. It
references the current quote, not a price snapshot, and deleting the quote
removes the selection. The
[SQL proposal](./proposals/contractor-job-finance-quotes.sql) is unapplied;
mocked API/browser checks, Prisma validation and TypeScript passed. Real
database concurrency and production remain unverified.
The [SQL proposal](./proposals/contractor-job-financial-entries.sql) is
unapplied. Focused mocked API/browser tests, Prisma validation and TypeScript
passed; database, concurrent edits and production remain unverified. Paid AI
receipt extraction, photo replacement/deletion and complete actual profit are
not implemented. Do not activate without the stated schema safeguards.
The finance proposal also has optional merchant/subtotal/tax and receipt-path
fields; any isolated table created from an older proposal needs a reviewed upgrade.

Receipt photos are prepared behind the additional default-off
`CONTRACTOR_RECEIPTS_ENABLED` and `CONTRACTOR_RECEIPT_REGISTRY_DATABASE_READY`
gates and private Blob configuration. Manually
entered receipt details are editable before saving; one original JPEG, PNG or
WebP photo can be attached after saving an actual expense. Only the owning
contractor of a currently assigned job or eligible private project can upload
or read it; the private-project path has additional gates. Focused mocked
storage/API and browser checks passed; no real storage, database concurrency
or production verification was performed. Experimental browser text recognition
can suggest unambiguous labelled merchant, ISO date, subtotal, tax and total
fields from an attached photo; the contractor must review and save them in
the expense form. The expense form can also read a locally selected photo
before saving without uploading it; attaching the original is a separate,
gated step after saving. Contractors can alternatively paste device-recognized text
for local suggestions; the text is not sent to a server. Manual entry remains
available. Parser and mocked browser checks passed; real browser/device availability and
recognition accuracy are unverified. This does not implement paid AI
extraction. Uploads register objects before storage and lock the registry row
before attachment. The unscheduled, authenticated reconciler is separately
default off behind `CONTRACTOR_RECEIPT_RECONCILIATION_ENABLED`, the registry
database gate, and an isolated-preview gate plus
`CONTRACTOR_RECEIPT_RECONCILIATION_PREVIEW_ENABLED` outside production. It
checks up to 100 due registered objects per run, keeps referenced originals,
and retries deletion for unreferenced objects, including after parent deletion.
Tombstones and identifying paths remain indefinitely and become eligible for
rechecking after one day to catch delayed uploads; no scheduler was enabled.
This carries ongoing cost and
privacy implications and does not discover legacy unregistered blobs. The
[registry SQL proposal](./proposals/contractor-receipt-object-registry.sql)
is unapplied. Mocked lifecycle checks and TypeScript passed; actual storage and
database concurrency are unverified. Before activation approve retention and
cost policies, inventory legacy objects, drain older upload code, and test
isolated locking, retries and database/blob recovery. No paid extraction or
automatic communication was enabled.

The dashboard links to one gated month calendar for assigned marketplace jobs
and private CRM customers. The existing job controls are reused. Private
customer appointments support site visits, project work, rescheduling, manual confirmation,
cancellation and iCalendar export without sending messages. They use a
separate internal record type because marketplace appointments require a real
job/homeowner, but both types share the calendar and serializable conflict
checks. Existing marketplace schema is unchanged. The additional default-off
`CONTRACTOR_CUSTOMER_APPOINTMENTS_ENABLED` flag requires the existing
appointment and CRM gates, plus the unapplied
[appointment proposal](./proposals/contractor-customer-appointments.sql)
and CRM proposal. Mocked API, conflict and browser checks, the existing
appointment policy test, Prisma validation and TypeScript passed. Real database
concurrency and production remain unverified. Rescheduling clears recorded
confirmation, checks conflicts and requires confirmation separately. The calendar
and customer selector load additional results in pages of 100.

Separately gated private-customer self-confirmation links are prepared. The
contractor shares a signed link manually; the customer can preview and
confirm, without any external message being sent. A separately gated in-app
contractor alert is described above. A successful
confirmation or appointment change invalidates prior links. The contractor
must refresh the calendar to see confirmation. Links expire within 24 hours or
at the appointment time and authorize whoever possesses them, not a verified
identity. The feature requires default-off
`CONTRACTOR_CUSTOMER_CONFIRMATION_ENABLED`,
`CONTRACTOR_CUSTOMER_CONFIRMATION_DATABASE_READY` and
`CONTRACTOR_CUSTOMER_CONFIRMATION_RATE_LIMIT_READY`, plus a securely managed
64-hex-character `CONTRACTOR_CUSTOMER_CONFIRMATION_SECRET`. The rate-limit
flag is only a readiness gate: implement and verify distributed public
endpoint protection and review browser-fragment privacy before activation.
The revised appointment proposal includes the revision field; older isolated
tables need the [review-only upgrade](./proposals/contractor-customer-appointment-confirmation-upgrade.sql).
Keep database-ready set while appointment changes are possible after schema
upgrade; otherwise disable confirmation and rotate the signing key before
re-enabling. Mocked API/browser checks and TypeScript passed; actual
concurrency, rate limiting, secret deployment and production are unverified.

The contractor dashboard and existing assistant link to a new default-off
private customer interface. Its API scopes records to active contractors;
manual and external contacts remain unlinked, while QuoteXbert links require
an owned, non-seeded project conversation. Editable notes, status and
follow-up dates do not send communications or reminders. The external source
also supports separately gated one-use inquiry links, not a provider integration. Existing project history
is shown with disclosed limits. An in-page queue shows up to 20 overdue and
seven-day follow-ups for new and active customers, without sending reminders;
it is not quote-specific, and its records can be edited directly. CRM and database-ready flags, plus isolated
preview flags outside production, are required and remain disabled.

The [review-only SQL proposal](./proposals/contractor-customers.sql) has not
been applied. Mocked API ownership, input and gate tests, focused browser
checks, Prisma validation and TypeScript passed; real database, concurrency and production
checks remain outstanding. Explicit approval, migration-history review and a
verified recovery point are prerequisites for any production schema change.
Scheduling, expense and profitability features remain unfinished.

## Connected content continuation — 2026-12-10

- Project conversation image delivery is prepared behind default-off
  `CONVERSATION_IMAGES_ENABLED`, with separate explicit Production approval
  or isolated-preview gates. It reuses the message attachment field and the
  existing private Blob credentials. The original is retained, read access
  checks the exact conversation participants, and an on-demand 960px display
  image appears in both messaging interfaces. Photo messages do not trigger
  AutoPilot. Disabled environments continue blocking the earlier silent image
  loss. Mocked storage/API, browser and TypeScript checks passed; no real
  upload or database transaction was run. Unchanged photo retries use a
  request ID and payload fingerprint; mocked replay and conflict checks
  passed, but actual database concurrency remains unverified. Before enabling,
  verify schema, private storage and both inboxes in isolation; implement safe
  orphan reconciliation/retention for failed or concurrent writes and
  deletion, and review storage costs. No flag or service was enabled.
  The unrelated `multi-contractor-isolation.test.ts` source assertion failed:
  it expects `prisma.conversation.upsert` in job acceptance, which currently
  uses `tx.conversation.upsert`. The focused attachment and authorization
  checks passed; this outdated assertion was not changed.
- The shared affiliate recommendation category matcher recognizes plural
  renovation labels and the existing `living-room` category ID. Catalogue
  approval and safe-link checks remain unchanged. Focused category and
  safe-link tests and TypeScript passed; production behavior is unverified.
- The contractor dashboard now shows up to five recent unread project
  conversations via the existing authenticated conversation API, with links
  to the existing conversation page. This is separate from the Messages inbox,
  not a unified inbox; viewing the panel does not send or mark messages read.
  The conversation page offers an explicit mark-as-read action through the
  existing authorized endpoint; it does not automatically mark messages read.
  Mocked-browser populated, empty, error and manual mark-read checks and
  TypeScript passed; real account and production behavior remain unverified.
- The conversation estimate-approval panel now resets between conversations;
  previously a prior approval could remain visible while the next conversation
  loaded. The API also requires approve/decline requests to identify the task's
  conversation, as the existing panel already does. Mocked API mismatch,
  browser delayed-load switch and TypeScript checks passed. Production and
  database-backed behavior remain unverified; gates are unchanged.
- The contractor dashboard now links to up to ten unexpired pending estimate
  approvals in eligible active conversations. The authenticated summary
  returns only the display fields needed and does not generate estimates or
  reserve credits. Existing task approval, database, AutoPilot, AI and
  spending gates remain unchanged, and the dashboard reports when unavailable.
  Mocked API and browser checks and TypeScript passed; database-backed and
  production behavior remain unverified. The private virtual office remains
  incomplete.
- The gated curated-draft worker now takes a transaction advisory lock before
  duplicate checks and creation, intended to serialize concurrent workers
  even across day slots. Mocked concurrency tests passed and the lock query
  ran in isolated PGlite; multi-connection PostgreSQL concurrency has not
  been tested. Editor/worker races and semantic
  duplicates remain outside this protection. No automation was enabled.
- Completed the missing manual Blog Studio review path for curated guide
  proposals. An admin can compare current/proposed content and explicitly
  approve a live article update or reject it; the unified overview surfaces
  guide proposals and pending catalogue candidates. The reviewed proposal
  and article content are checked under row locks, and bounded bundle
  sections avoid overwriting unrelated article text. Legacy unbounded
  proposals require recreation; an existing unbounded published section
  cannot safely be replaced automatically. No article was changed.
  [Proposed SQL](./proposals/seo-content-update-proposals.sql) is unapplied;
  this checkout has no matching migration for that existing Prisma model.
  Review all prerequisite schemas, migration history and recoverability, and
  obtain explicit approval before any Production DDL. Browser and mocked
  transaction checks passed. Proposed table DDL and row-lock SQL ran in
  isolated PGlite; Prisma/database concurrency and Production operation
  remain unverified. Existing write gates remain unchanged.
- The gated contractor dashboard now shows timestamps and recorded handoff
  reasons for recent private activity. The list is historical, not an
  outstanding-task queue. Mocked-browser and TypeScript checks passed; no
  AutoPilot or spending flag was enabled.
- The content overview shows valid Feed and authorized SEO schedule times in
  UTC and flags missing or invalid dates for review. It does not enable any
  scheduler or override approvals. Focused rendering and TypeScript checks
  passed; production behavior remains unverified.
- Business-logo uploads now attempt lossless WebP only for supported 8-bit
  sRGB images without embedded metadata, and keep the original if the result
  is not smaller. Profiled or orientation-bearing logos retain their bytes;
  homeowner evidence uploads remain unchanged. Focused transparency/pixel,
  metadata and upload checks passed locally; production remains unverified.
- Added an authorized 960px maximum private-photo display variant alongside
  the existing 480px thumbnail. Saved-project cards, job galleries and
  private upload previews offer responsive candidates and retry the original
  if a derivative fails. Variants remain on-demand and private/no-store;
  originals and legacy external/local paths are unchanged. Focused
  authorization, dimensions, mocked-browser selection/fallback and
  TypeScript checks passed locally.
  Production and deployed image quality remain unverified.
- Began the contractor office continuation while Amazon, schema and hosting
  dependencies remain blocked. The AutoPilot dashboard links recent private
  drafts and handoffs to conversations in the contractor's existing message
  list. Missing or inaccessible links display an error, and mobile users can
  return to the message list. Switching conversations is blocked until an
  unsent message or attachment is cleared or sent, and while send or AI
  enhancement is in progress, to prevent recipient mix-ups. Items may already
  be handled; this is not an
  outstanding-work queue. Focused local checks and TypeScript passed; no
  automation, messaging, AI operation or paid service was enabled. Production
  and end-to-end account behavior remain unverified.
- The content overview includes unlinked curated bundles awaiting review and
  links to the existing bundle editor. Linked bundles remain represented by
  their Feed posts rather than duplicated. Focused rendering checks and
  TypeScript passed; production rendering remains unverified.
- Blog Studio can prepare one private catalogue-linked buying-guide starter
  at a time for an unused approved topic, with no AI call or publishing.
  Approval requires removing the editorial note and substantially rewriting
  the template; the overlap heuristic is not an originality or fact check.
  Creation needs an existing SEO settings row and verified catalogue matches.
  Mock checks passed; the database lock and production flow remain unverified.
- Latest public-site availability check at 17:02 UTC returned HTTP 402 and
  Vercel `DEPLOYMENT_DISABLED`. Do not claim production verification; resolve
  hosting separately without enabling unapproved charges.
- Prepared deterministic selection of up to three verified, approved,
  category-matched catalogue products for future SEO drafts using the
  existing article/product relation. Blog Studio displays associated products
  and published recommendations prioritize still-active associations.
  Blog Studio can choose automatic or exclusive manual products for drafts
  and approved articles; saving resets approval, and an empty manual list
  excludes products. Published-article selection changes are not supported.
  Mode changes use existing SEO events, and product approval respects manual
  selections. Mock tests passed; database transaction behavior and end-to-end
  operation remain unverified. Drafting stays hard-disabled with no paid calls.
- Saved-project cards use private thumbnails for both before photos and AI
  concepts, retrying the original if thumbnail generation fails. Focused
  thumbnail, access and fallback checks passed; original images are unchanged.
  The shared saved-project list and uploaded-photo previews also use these
  thumbnails; local previews and full-detail views retain their existing paths.
- Existing static blog Unsplash images with valid source dimensions now offer
  responsive aspect-ratio-preserving candidates; inline images load lazily.
  Existing sources and rights status are unchanged. Focused source-set and
  fallback tests passed; live rendering has not been verified.
- Curated drafting now skips exact caption-and-guide-section duplicates
  beyond the 30-day product cooldown. The dashboard also surfaces approved
  articles needing schedule review or with unavailable authorization status.
  Exact matching is not semantic detection. Worker-to-worker locking is now
  prepared as described above; automation gates remain unchanged.
- Prepared a single-ASIN Amazon.ca Creators API adapter and admin route, hard
  disabled in code. Mock-only tests cover requests and the disabled route; no
  credentials, external API call, lookup UI, product import, service
  activation or automatic approval was made. Before enabling, verify account
  and usage rights, secure credentials, explicitly approved service/spending,
  rate limits and bounded usage; retain manual catalogue review.
- Added an admin-only browser-local Amazon report viewer and optional
  comparison with manually entered reference amounts. It does not upload or
  persist reports, infer report type, prove payouts, or reconcile analytics
  clicks. Test actual authorized exports and the reconciliation policy before
  operational use.
- The [master roadmap](./QUOTEXBERT-MASTER-ROADMAP.md#connected-content-continuation--2026-12-10)
  records the image variants, tracking-ID settings proposal, catalogue
  recommendations, curated guide draft and unified content overview.
- Curated Feed drafting now has a separately gated daily or weekday schedule
  preference; it needs the proposed schema and a scheduler. The flag is off,
  so the existing daily behavior is unchanged.
- Feed cards offer two responsive WebP variants; the original full-size Feed
  endpoint retains the existing no-store and publication checks.
- Tracking-ID storage requires unapplied schema work and account/link approval.
  Product API access, licensed imagery, commission reconciliation, generation
  scheduling and additional image paths remain incomplete. No Production DDL,
  paid service, billing setting or automation flag was changed.
- Focused tests and TypeScript passed. Preserve the unrelated unstaged
  marketplace test edit below; it is not part of this phase.

## Development continuation — 2026-12-10

- Continued from `fee15f8` on `live` while preserving the unrelated unstaged
  `scripts/marketplace-test-isolation.test.ts` edit documented below.
- Implemented the missing manual SEO/blog editorial-image upload in the
  existing Blog Studio. It uses shared browser and server optimization,
  produces bounded WebP display images, requires alt text and a public image
  credit, and renders only trusted QuoteXbert public-Blob image URLs.
- Focused image tests, TypeScript and the Next.js production build passed.
  No database migration, paid generation, scheduler, billing or feature flag
  was enabled. The change is not yet Production-deployed or live-verified.
- Remaining image work includes dedicated thumbnails, additional eligible
  display-photo paths, legacy image conversion decisions and deployed visual
  verification. Amazon image permissions and dependable affiliate reporting
  remain external/unfinished; do not scrape or rehost restricted imagery.

## End-of-night checkpoint — 2026-12-09

This section supersedes the older snapshots below. The
[master roadmap](./QUOTEXBERT-MASTER-ROADMAP.md) remains the authoritative
feature checklist. This checkpoint was prepared on December 9 in Eastern time
(December 10 UTC).

### Git and preserved work

- Worktree: `C:\Users\quote\QuoteXbert-ai-qa`, branch `live`. The latest
  completed **code** commit before this handoff is `19db1a0` (Improve blog
  photo loading and fallbacks). The handoff itself is saved in a subsequent
  documentation commit; use `git log -1` and compare `origin/live` on resume.
- `scripts/marketplace-test-isolation.test.ts` has a pre-existing, unrelated
  unstaged edit: additional test-account isolation assertions and a changed
  expected email guard. It was not included in the release or verified as
  part of this checkpoint. A separate local backup is
  `C:\Users\quote\.copilot\session-state\0242a893-c8d7-4c1c-b60d-f6255cc495b7\files\marketplace-test-isolation-unfinished.patch`;
  it was checked against the unchanged worktree and is not on GitHub. Preserve
  the edit in place; do not reapply the backup over it, overwrite, stash,
  commit or treat it as completed work without understanding its origin.
- `C:\Users\quote\QuoteXbert` is a separate recovery-branch checkout with
  existing untracked material. It was not cleaned, modified or released.
  Keep both worktrees and existing configuration and database connections.

### Today's completed work

All commits below are on `live`; code presence is not proof of production
deployment, enablement or live acceptance.

| Commit | Completed work |
| --- | --- |
| `8c85ef4` | Avoid mobile badge polling on desktop. |
| `bd7d436` | Reduce background polling and concurrent redundant role requests; remove the disabled SEO-draft cron schedule. |
| `2b539d4` | Fail cron authentication closed when `CRON_SECRET` is missing and remove unused follow-up query data. |
| `8ca5c30` | Secure lead-pricing administration and replace incompatible pricing SQL with Prisma. |
| `a255769` | Prepare the Revenue Management Centre and gated audited credit-adjustment workflow using existing ledgers. |
| `ed048c2` | Add read-only subscriber review and document revenue migration and business decisions. |
| `af490c1` | Lock unaudited pricing writes and consolidate revenue approvals; guarded local finance and pricing-proposal tests passed. |
| `81c3f27` | Extend the existing assistant with a reviewed, account-bound visualizer handoff and role-aware navigation. |
| `fc83d9a` | Extend assistant planning, same-tab context, editable private drafts and existing project/estimate/design handoffs. |
| `a5a8718` | Add shared photo optimization, repair portfolio uploads and prepare gated Feed and SEO content workflows. |
| `c1f68f7` | Prepare approved SEO publication, curated Feed drafts and category-matched affiliate recommendations. |
| `19db1a0` | Add responsive blog card photos and loading/broken-image states for blog cards and heroes. |

For the SEO/Amazon increment, 17 focused SEO, affiliate, schedule and cron test
scripts passed. Source-only TypeScript validation passed for 1,230 files after
excluding generated `.next/types`. Standard `tsc --noEmit` still reports the
two known stale optional-request errors in generated appointment/customer
types; no new source errors were reported. Cron missing-secret and simulated
provider-failure logs were expected gate tests, not production observations.
Earlier guarded disposable PostgreSQL tests covered financial adjustments and
the proposed pricing audit, and SEO scheduling concurrency, rollback,
authorization and UTC handling. Those disposable databases were removed and
their test cluster stopped; no production migration was run.

### Feature and activation status

| Area | Built and locally checked | Enabled or production verified |
| --- | --- | --- |
| Images | Browser and Sharp server compression for profile, portfolio and Feed display uploads, with a practical 500 KiB target; portfolio upload fixed; loading/failure states on Feed, portfolio and blog images. Lead/evidence originals and logos are preserved. | Production size, quality, browser and storage behavior not verified. Other photo inputs, blog uploads, dedicated thumbnails and broader responsive work remain incomplete. |
| Inspiration Feed | Existing posts, likes, saves, comments, sharing, categories, moderation and approved product links; daily gated curated-draft checks at 14:00 UTC and hourly approved-post publishing are registered with the project scheduler. | Both workers remain disabled by existing feature/database and Production approval flags; no paid generation or automatic publishing is active. Production Feed, schema and storage readiness are unverified. Text screening cannot replace human image, QR and rights review. |
| SEO blogs | Existing GTA/Durham topics, internal links, metadata and sitemap; human review; configurable weekday slots; daily draft and hourly approved-publication cron registrations; normalized duplicate-body checks across generation and publication/update paths. | No draft or scheduled-publishing gate was activated in this increment; deployed values remain unverified. A dedicated key, approved monthly budget/model rates, global request limit, schema readiness, explicit environment approval and the unapplied settings/event schema proposal remain requirements. Topics are source-managed; current branch lacks Search Console opportunity data and admin topic editing. Images and live editorial flow remain incomplete. |
| Amazon Associates | Existing approved catalogue, blog/Feed/visualizer recommendations, outbound click events, browser-local review of supplied Amazon reports and Amazon's required disclosure. | Recommendations remain behind existing Feed/database gates. Production account/tag, tracking URLs, analytics and product permissions are unverified. Creators API remains disabled; report summaries are not persisted, so historical revenue reconciliation is unavailable. Product imagery and buying-guide coverage remain incomplete; do not scrape or rehost restricted imagery. |
| Renovation assistant | Existing popup supports homeowner and contractor context, private editable job drafts, explicit confirmations, reviewed text handoffs and attaching owned results to existing projects. | Guided AI and spending retain existing gates. Cross-device conversation history, direct photo handoff and live end-to-end testing remain outstanding. |
| Revenue centre | Admin read-only subscriber review, readiness overview, hypothetical acquisition planning and gated, audited credit controls; separate lead and AI ledgers retained. | Financial configuration and actual Stripe state are unverified. Pricing writes are deliberately locked; approved prices, persistent configuration, reconciliation and activation decisions remain outstanding. No billing or customer subscriptions were changed. |

For detailed Feed and SEO flags and the SQL proposal, see the current-priority
section of the [roadmap](./QUOTEXBERT-MASTER-ROADMAP.md#current-priority--images-inspiration-seo-and-affiliate-content)
and [SEO schema proposal](./proposals/seo-publishing-schema.sql).

### Outstanding bugs and production blockers

- The previous handoff recorded an HTTP 402 on December 9, but the user's latest
  direction says the public website is operational. This feature increment did
  not investigate Vercel or verify the deployed commit; defer deployment and
  compatibility checks to the separately requested launch-preparation phase.
- The historical `GET /api/quotes` HTTP 500 and manual quote-draft
  authentication failure remain unresolved. Fresh redacted runtime logs and
  real-session verification are needed after hosting is restored. The complete
  homeowner/contractor quote, acceptance, messaging and status journey has not
  been verified; do not claim otherwise or create unnecessary test records.
- All 27 public blog **metadata** image URLs returned successful HEAD responses.
  This does not cover every article image, image rights, actual loading speed
  or a production visual audit. Several older local profile PNGs were around
  1.7 MiB and were not retroactively changed.
- The full-period cause of the Vercel CPU allowance overrun was not established.
  Request reductions were implemented, but static/ISR separation and broad
  optimization remain deferred, not production-verified.
- Do not activate billing, set unapproved pricing, enable paid services, run
  production migrations or change live customer records. Production schema
  changes require approval of exact DDL, migration-history review and a verified
  recovery point. Do not spend or automate acquisition budgets.

### Remaining development checklist, in priority order

1. Finish the current image optimization scope, preserving evidence originals.
2. Complete Inspiration Feed functionality and rights-reviewed content
   preparation while retaining moderation and existing gates.
3. Configure and verify the existing SEO schema proposal and approval gates
   only after explicit approval; keep paid generation and automatic publishing
   disabled until then. Topic/query management and Search Console integration
   remain code-managed/not available in this branch.
4. Configure eligible Amazon account/tag access and approved product media;
   preserve report provenance and add durable revenue reconciliation only after
   the required data/permission path is approved.
5. Continue the existing renovation assistant and photo estimator/visualizer.
6. Complete contractor AutoPilot/private office, then CRM, scheduling and
   follow-ups, without bypassing existing approval or spending controls.
7. Add receipt scanning, expenses and job profitability; propose any necessary
   schema before migration.
8. Extend project management, milestones and quote comparison.
9. Develop Renovation Passport and multi-property support.
10. Develop a customer voice receptionist only after provider, consent and
    cost decisions are approved.
11. Verify and complete the existing iOS application shell and release setup.

Once hosting is restored, diagnose the quote/authentication errors and verify
the existing live quote and messaging journey using fresh logs and appropriate
authorization. Broader optimization, comprehensive testing and final polish
belong to the separate later phase requested by the owner.

### Exact task to resume tomorrow

Continue website-wide image optimization in the existing pipeline: map the
blog/photo upload and storage paths, then extend safe optimized display-photo
and responsive thumbnail handling to an eligible existing path with focused
tests. Preserve original homeowner evidence and protected documents, avoid
duplicate systems, and do not enable paid services or execute migrations.
Continue the remaining Feed, SEO and affiliate work afterward.

### Shutdown

The shutdown check found no running Node or PostgreSQL processes. No unrelated
business service was stopped, and no environment variable, connection or
database configuration was modified. Do not start a persistent development
server for this checkpoint.

---

## Historical handoff — 2026-12-05 UTC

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
3. **SEO and affiliate content:** Daily drafting and hourly approved-publishing
   cron entries are registered, but no gate was activated in this increment;
   deployed values remain unverified.
   Drafting additionally requires `SEO_DRAFT_AUTOMATION_ENABLED`,
   `SEO_DRAFT_BUDGET_APPROVED`, `SEO_PUBLISHING_SCHEMA_READY`,
   `SEO_DRAFT_OPENAI_API_KEY`, `AI_GLOBAL_DAILY_REQUEST_LIMIT`,
   `SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS`,
   `SEO_DRAFT_CONTEXT_WINDOW_TOKENS`,
   `SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION`, and
   `SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION`, plus environment-specific
   approval. Scheduled publishing also requires the verified schema and
   per-article authorization.
   The proposed settings/event SQL is not a production migration; review actual
   history and definitions, verify a recoverable backup, and obtain approval
   before any production DDL. Content-body duplicate checks now cover generation
   and publication/update paths. The current topic list is source-managed;
   Search Console opportunity data and admin topic editing are absent.
   Amazon's official Associates disclosure is present; the Creators API remains
   disabled, product/account permissions are unverified, and report summaries
   are browser-local rather than retained. Preserve actual report provenance
   and do not invent conversion or commission data.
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
