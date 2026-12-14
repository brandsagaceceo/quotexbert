# QuoteXbert Master Production Roadmap

Status legend: DONE, PARTIAL, BLOCKED, NOT STARTED, DEFERRED.

This is the single development checklist for the existing QuoteXbert platform.

## Release preparation — consolidated requirements

The next phase is release preparation, not new feature expansion. The table
distinguishes code present in the development branch from launch evidence.
Older "current increment" headings below are historical checkpoints, not
instructions to start another feature.
Historical manual Feed and compatibility SQL were applied in production;
Prisma migration history remains partially reconciled. Never run all pending
migrations. Review the exact target, existing data, history, backup and rollback
and obtain approval for each change. Existing billing, data, subscriptions and
payments must be preserved; new paid automation and advertising charges remain
unapproved. No row below authorizes production changes.

| Area | Completed development | Outstanding testing | Database | External configuration / activation |
| --- | --- | --- | --- | --- |
| Instagram-style Inspiration Feed | Existing Feed has vertical posts, likes, follows, sharing, zoom, tabs and refresh; gated galleries, confirmed before/after comparison, collections and human review reuse it. Contractors cannot comment or reply. Durable gallery image reconciliation is prepared. | Authenticated upload, individual moderation, public display, homeowner comments, contractor denial, privacy/revocation, late uploads, retries, collections and mobile gestures using isolated real Blob and database. Review content rights and legacy posts. | Historical manual Feed schema was applied; gallery/collection and image-registry migrations remain unapplied and require separate review. Drain old uploaders, inventory legacy/orphan objects and rehearse backfill. | Verify private Blob/OIDC, moderation staffing, registry retention/costs, authenticated reconciliation operation and monitoring. Separately approve manual Feed and gallery exposure; scheduled publishing and paid generation stay off. |
| Social, Swipe and Professional Job Board | Existing professional board remains; gated Social and Swipe views reuse the same jobs and existing review/unlock path. Preference is per contractor/browser. | Authenticated desktop/mobile photo navigation, entitlement/privacy boundaries, quote and unlock handoff, no automatic credit spending, two-way messaging and quote/status refresh. | Verify existing board schema and enabled paths; no separate board schema was introduced for modes. | Review flags and separately approve enabling modes; preserve current subscriptions and contact protections. |
| Marketing Centre and native advertising | Gated inquiry, private creative review, manual campaign approval, placement and browser-measured reporting reuse existing guides/catalogue. | Authenticated inquiry, creative upload/approval/revocation, placement frequency/targeting, rights, disclosure, measurement and account-erasure tests. Metrics are not fraud-verified. | Inquiry and campaign migrations are unapplied; creative retention and account-deletion cleanup remain incomplete. | Verify private storage, approved internal guides and licensed imagery; approve schema, placements and activation separately. No ad charges; competing contractors get no direct-contact advertising. |
| Unified QuoteXbert AI | One assistant provides free role-aware navigation and existing guided drafts; AutoPilot remains separately gated. | Verify both roles, image context, explicit credit consent, approval, takeover, settlement and no-model manual navigation. | Review only the selected assistant, task-approval and AutoPilot schema dependencies; existing compatibility null guards prohibit unapproved paths. | Verify provider/model rates, limits and credentials; separately approve paid AI and any automation. |
| Contractor Virtual Office | Existing CRM, quotes, appointments, private projects, milestones, changes and manual finances are reused; manual paths are intended to remain free. | Authenticated end-to-end ownership, customer confirmation, quote/expense accuracy, privacy, retries and free-without-credits workflows. | Review only migrations for selected office features, their guards, dependencies and recovery. | Verify private storage and messaging controls; approve feature gates separately. No automatic external communication. |
| AI credit purchases | Separate AI and lead balances, metering, reservations, checkout and webhook groundwork exist behind gates. | Isolated real PostgreSQL and Stripe sandbox checkout, duplicate and delayed events, settlement, refunds/disputes, cancellation, account isolation and free manual paths. | Review exact wallet, ledger and approval migrations; do not replay incompatible partial history. | Approve prices, tax, meter rates, refund policy, provider budgets and each purchase/spending gate. Existing subscriptions remain unchanged. |
| SEO and Amazon affiliates | Existing articles, metadata, editorial approval, approved product catalogue, disclosures and outbound click events are reused. | Verify sitemap, approved guides, rights/disclosures, tagged links, analytics and editorial flow; clicks do not prove sales. | Review selected SEO settings/event and Amazon proposal SQL against actual history; do not apply unrelated proposals. | Verify Associates account, tags and authorized imagery; Creators API, paid drafts and automatic publishing stay off pending separate approval. |
| Voice receptionist | Offline consent, preview gateway, protocol and reservation foundations exist; this is not a callable service. | Secure live lifecycle, consent, real provider compatibility, escalation, hard spend/hang-up limits, retention and controlled calls remain unverified or unfinished. | Preview administration migration is unapplied; review only if this deferred feature is pursued. | No number, provider, spending or communications approved; keep production disabled. |
| iOS application | Existing Capacitor shell, role-aware navigation, permission descriptions and deep-link groundwork exist. | Supported shipping architecture, native authentication, account deletion, privacy, payments, push and physical-device/Xcode testing remain incomplete. | No iOS-specific foundation migration identified; separately review any future dependencies. | Apple signing, domains/APNs and App Store policy/release approval are outstanding; no distribution or paid service authorized. |
| Existing Stripe billing reliability | The existing signed webhook now propagates subscription database failures, retries unprocessed events, and atomically deduplicates legacy invoice records and entitlement updates. Known ordinary subscriptions avoid top-up table access and unnecessary lookup when that schema is unavailable; ambiguous subscriptions fail closed if verification fails. Local signed PostgreSQL fixtures cover failures and concurrent duplicates. | Confirm deliveries since restoration and compare Stripe subscriptions with QuoteXbert read-only; verify existing checkout and real signed retries in an isolated Stripe sandbox. Review historical events previously marked processed despite failed writes; they will not be automatically repaired or replayed. Prior runtime logs identified `P2021` for the absent top-up table on Dec 7–8; Dec 9–10 retries returned 402, without establishing exact suspension timing. | No migration is introduced by this fix. Confirm actual production schema/history and top-up table readiness without applying a migration. | Read-only check the active `/api/webhooks/stripe` destination and signing configuration; no event resends, subscription edits, refunds or setting changes without approval. Successful post-restoration delivery and synchronization remain unverified. |

## Inspiration Feed social enhancements — IMPLEMENTED / GATED

The existing double-tap like, animated heart, zoom viewer, For You / Following
filters and pull-to-refresh remain in use. Posts can additionally use up to five
privately stored, individually reviewed images with carousel navigation, counters
and dots. Explicitly confirmed before/after pairs offer a comparison slider;
legacy single composite images remain unchanged. Named collections organize
existing saved posts and are private to the account. Contractors still cannot
comment or reply.

The proposed `20261214170000_add_inspiration_galleries_collections` migration
has not been applied. `INSPIRATION_GALLERY_DATABASE_READY` and
`INSPIRATION_COLLECTIONS_DATABASE_READY` default off. Before enabling either,
review the migration history, obtain separate production schema and activation
approval and verify recovery. Test authenticated uploads, private storage,
individual-image moderation, revocation, collection isolation and mobile
gestures in an isolated environment. Gallery uploads now require the separately
gated image registry and reconciliation; pending paths are recorded before
upload and deletion tombstones retry on the existing authenticated storage
reconciliation endpoint. Account deletion hides posts and queues registered
objects. Mocked-storage and disposable PostgreSQL tests passed; actual Blob
access and operational retries remain unverified. The image relation prevents
post deletion while extra private blobs remain. The registry migration is
unapplied and does not inventory already-orphaned or legacy single-photo
objects. Complete the safeguards and approvals in the handoff before activation.
After gallery records exist, keep its database-ready flag on until all image
records are safely removed. No advertising charges, paid automation, or
production migration was activated. Do not automatically apply earlier
unapproved Marketing Centre migrations when preparing this migration.

## Job discovery and advertising — PARTIAL

Social and swipe job views reuse the existing filtered board and are default
off. Browser-local contractor preferences and review-only handoff are in
place; authenticated end-to-end testing remains. A default-off Marketing Centre
inquiry, private creative review and manual sales-follow-up foundation is in
place. Default-off campaign drafts, manual approval/activation, scheduled
placements and browser-measured reporting are implemented but not activated.
Measurements are not fraud-verified. Proposed migrations, private-image
retention, authenticated end-to-end tests, content rights and production
activation require separate review and approval. See the
[handoff](./DEVELOPMENT-HANDOFF.md#job-discovery-and-advertising--partial)
for safeguards and outstanding work.

## Current development increment — iOS application foundation

**PARTIAL / NOT RELEASE READY.** Reused the single existing Capacitor iOS
project, responsive role-aware website navigation and existing backend. Added
camera/photo usage descriptions, native push plugin/delegate groundwork, a
bundled connection-error screen and strictly allowlisted deep-link event
handling for existing homeowner and contractor pages. An iOS-only profile panel
shows notification permission without requesting it, and links to the existing
privacy and notification settings.
The existing mobile header provides iOS role-specific links to the existing
homeowner and contractor tools without bypassing their safeguards.
Existing notification list and mark-read endpoints now verify account ownership.
No push registration, native service, billing or production change
was activated. The current remote `server.url` is for preview, not a
production-supported architecture; account deletion, native auth validation,
push delivery, domain association, App Store payment compliance and real iOS
testing remain blockers. See the [handoff](./DEVELOPMENT-HANDOFF.md#ios-application-foundation)
for exact Mac steps and review requirements.

## Paused increment — voice receptionist foundation

Added an unhosted, default-off Twilio inbound/consent and WebSocket gateway
factory with short-lived signed tickets, one-use reservation claims, bounded
buffers and a media-session deadline. An isolated loopback test exercises
synthetic audio, replay rejection and backpressure. A separately gated,
production-disabled OpenAI Realtime connector uses the existing client and
official endpoint but is not wired to a running service. No real call or paid
request was made. This is not a working 24/7 service or a proven hard
telephony/spending limit. The
[handoff](./DEVELOPMENT-HANDOFF.md#voice-gateway-and-inbound-preview-foundation)
lists the remaining integration, privacy and approval blockers.

Prepared default-off, non-production-only persistent administration for
settings, consented call records, estimated retained-record costs and manual
deletion. A separate preview reservation ledger reuses analytics with
serializable transactions and duplicate protection. The migration is
unapplied; database and concurrency behavior have only been mocked. Neither
ledger nor settings are connected to live calls; there is no live call writer,
automatic retention or spend enforcement. See the
[handoff](./DEVELOPMENT-HANDOFF.md#voice-receptionist-preview-administration).

An unconnected protocol bridge now translates Twilio and realtime audio with
bounded buffers, stream checks and interruption handling. It has only been
tested with synthetic events, is not a callable service and does not enforce
spending or duration. See the [handoff](./DEVELOPMENT-HANDOFF.md#telephone-audio-protocol-foundation).

The unhosted gateway also supports an explicitly consented keypad callback
request through an injected existing call-storage function, without an AI
socket or automatic communication. An unstarted, separately gated preview
factory wires the existing storage and budget services. Simulated tests cover
consent, changed numbers, duplicate requests and the signed loopback route;
database behavior, live provider behavior and staff notification remain
unverified.

The existing assistant now also includes default-off, opt-in browser speech
input and explicitly requested read-aloud. Transcripts require manual review
and send through the existing assistant; no telephone provider is connected.
The browser preview flag has not been enabled in production. See the
[handoff](./DEVELOPMENT-HANDOFF.md#assistant-browser-voice-preview).

From `90e6945`, prepared an offline, admin-authenticated planning sandbox
using the existing unified assistant prompt, draft parser and navigation
classifiers. It validates fictional consented callback requests and summaries
and computes illustrative call costs; no customer information is retained.
The disconnected Twilio signature adapter uses the official SDK but has no
webhook or live provider. The SDK requires Node.js 20 or newer.
No number, telephone call, paid AI, notification, production migration or
external communication was activated.

**PARTIAL / NOT LIVE:** Natural real-time telephone conversation, inbound calls,
live call history, summaries/notifications, authenticated account handoffs, real
escalation, automatic retention and enforced spending/call limits remain
unimplemented. The preview storage and sandbox are not substitutes. Complete and verify
the safety and infrastructure requirements in the
[development handoff](./DEVELOPMENT-HANDOFF.md#paused-increment--voice-receptionist-offline-foundation)
before requesting separate provider, spending, migration and activation
approval. The handoff compares Canadian Twilio and Telnyx availability and
published prices with OpenAI realtime model costs; pricing and privacy/residency
must be rechecked for the chosen account.

## Current development increment — prepaid AI credits

Continued on `development/unified-quote-assistant` from `53e3138`. This
increment reuses the existing AI/lead wallets, Stripe Checkout and webhook,
reservation/settlement/refund ledger, unified assistant and Revenue Management
Centre. It adds a one-time AI-only checkout control to the existing contractor
credit page, shown only when universal purchases, prepaid AI spending and the
contractor's explicit purchased-credit fallback permission are enabled. The
server requires explicit consent, enforces an idempotency key for Stripe
Checkout creation, and preserves the existing webhook fulfillment.
The checkout route remains default-off; no prices were approved and no billing
or AI spending was activated.

The contractor assistant now selects the configured lower-cost model for
routine text requests when its recorded provider rates justify that choice.
Photo, quote-drafting and explicitly complex renovation requests retain the
advanced model. Every selected model must have its own complete prepaid meter
configuration; complex requests do not silently downgrade when that model's
meter is missing. Existing pre-action maximum-credit approval and settlement
remain authoritative.

The existing Revenue Management Centre scenario tool now calculates
illustrative CAD provider-cost and minimum-price recommendations for up to
eight configurable package sizes from complete recorded usage. Exchange rate,
margin, processing fees and overhead remain explicit administrator inputs;
results are not saved or activated. Metered provider cost still uses configured
token rates rather than reconciled provider invoices, and actual CAD revenue
and profit margin are not reported.

Already present and reused: separate AI and marketplace lead balances,
transaction history, pre-action credit estimates, per-request reservations,
failed-operation credit release, duplicate AI-request protection, spending
caps, AutoPilot/receipt metering, and admin token/cost reporting. Complimentary
trial credits remain gated because a verified business identity and
one-trial-per-business protection are not established.

Focused model-routing, checkout, credit-history, assistant, credit-release,
reservation-reconciliation, unit-economics, admin API/UI and credit-meter
tests passed. Source-only TypeScript validation passed for 1,230 source files.
The standard project check still reports only the known stale
`.next/types` optional-request errors in contractor appointments and customers.
No database migration, production setting, external communication or paid
action was activated. The unrelated marketplace test edit and existing
recovery checkout remain untouched.

## Previous increment — Contractor Virtual Office and AI AutoPilot

Continued on `development/unified-quote-assistant` from `4d5c68f`. The existing
CRM, customer inquiries, appointments, quotes, follow-ups, finance/receipt
tracking, profitability tools and AutoPilot remain authoritative; this
increment adds no parallel office or quote system. Contractors can maintain a
private catalog of up to 50 CAD material unit prices and use it in the existing
free preliminary calculator. A task-approved AI preliminary estimate can use
only catalog rate IDs, stores material lines and labor/material totals in the
existing private quote draft, and remains unsent for contractor review.
Manual pricing and calculations do not require a subscription or AI credits.

The material-rate table is an unapplied proposal. Both
`CONTRACTOR_AUTOPILOT_MATERIAL_RATES_ENABLED` and
`CONTRACTOR_AUTOPILOT_MATERIAL_RATES_DATABASE_READY` remain off until its
schema is reviewed and approved and the database is verified. AI estimates
remain subject to the existing separate task-approval, prepaid-credit,
spending and AutoPilot gates. No production migration, billing change, paid-AI
activation or external communication was performed. Renovation Passport and
advanced multiple-property expansion remain deferred, not cancelled. This
feature increment is complete; no subsequent feature has been started.

Focused material-rate policy, ownership/gate, estimate-approval, quote-draft
and settings UI tests passed. Prisma schema validation and client generation
passed without connecting to a database. Standard TypeScript checking reports
only the pre-existing stale `.next/types` optional-request errors for
contractor appointments and customers; source-only validation is recorded in
the development handoff.

## Live feature increment — private project completion

The private contractor project completion workflow extends the existing
`SavedProject` and contractor CRM. A contractor records a completed-on date
and optional notes, then manually shares a 24-hour, one-use bearer link. The
private customer can confirm or request remaining work with deficiency notes;
each response and request is retained in project history. Tokens are hashed,
scoped to the current contractor, customer and project/customer versions,
revocable, epoch-bound, and consumed with an atomic update. A database
uniqueness guard prevents concurrent pending requests and locks the project
after final confirmation; deficiencies and withdrawals allow a follow-up
request. The feature uses no AI or paid services and sends no automatic communications.
The link does not verify identity, authorize payment or grant private-project
review eligibility.

The existing marketplace homeowner completion and review workflows are
unchanged. A homeowner who explicitly linked an owned Saved Project to a
property can now see the date of its homeowner-confirmed marketplace completion
in the existing property-history view. No amount is inferred. Contractor-owned
private project completions are not copied into homeowner property records:
the bearer link is not identity verification, and the homeowner retains control
of property records. A future owner-authorized bridge from a private project
completion into Renovation Passport remains outstanding.

The new [private project completion SQL proposal](./proposals/contractor-private-project-completions.sql)
is unapplied. Keep this workflow disabled until the proposal is reviewed and
explicitly approved, production migration history and recovery are verified,
the existing CRM/private-project gates and new completion/database-ready gates
are correct, distributed rate limiting protects authenticated management and
public preview/response endpoints, and a fresh UUIDv4
`CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_LINK_EPOCH` is set. Global-script
exposure, PostgreSQL concurrency, identity verification for private customer
links and production behavior remain unverified. Do not enable billing, paid
AI or automatic communications.

## Live feature increment — 2026-12-11

Commit `396e90c` completes the private contractor milestone customer-confirmation
link workflow in code. It is pushed to `live` but remains **default off and
production unverified**. This section supersedes the Dec 10 checkpoint's
unfinished-link status; no other feature was started.

The contractor may manually issue a 24-hour bearer link only for a completed
milestone on their own private customer project. The token is random and only
its hash is stored. Links are bound to the milestone, project and customer
versions; contractors can revoke a link or recorded confirmation; active or
confirmed links cannot be silently replaced by duplicate requests; confirmation
uses an atomic one-use update. A new random UUIDv4 link epoch is required on
every activation and must be rotated after each disable/re-enable cycle, which
invalidates outstanding links from the previous epoch. The customer page strips
the URL fragment before requesting a preview, tolerates React Strict Mode effect
replay, is no-index/no-referrer/no-store, and omits third-party tracking and
Clerk scripts. Anyone possessing a link can confirm; identity is not verified.
No email/message is sent, and confirmation does not close a job or authorize
payment.

The database model and dependent SQL are proposals only; no migration was
applied. Keep the feature disabled until the exact schema is reviewed and
approved for the target database, the existing private CRM/project/timeline
gates and `CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_ENABLED` and
`CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_DATABASE_READY` are correctly
configured, and distributed rate limiting covers both contractor link
management and the public preview/confirm endpoint. Set
`CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_RATE_LIMIT_READY=true` only after
that protection is in place. Configure a fresh UUIDv4
`CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_LINK_EPOCH` for each activation;
never reuse an earlier epoch. No production deployment, paid service, AI or
billing activation was performed. Focused mocked lifecycle tests and
`npm.cmd run typecheck` passed; real PostgreSQL concurrency and production
rate-limit configuration remain unverified.

## Overnight checkpoint — 2026-12-10

Development is stopped. Verified development increments through `c50690d` were
pushed to `live`; the checkpoint documentation follows that commit. Feature
preparations below are not evidence of production activation or verification.
All existing activation, migration, spending and communications restrictions
remain in force.

The next unfinished increment is a **private contractor milestone customer
confirmation link**. Its unverified work is preserved separately in the local
branch `checkpoint/private-milestone-confirmation-wip` at `4a81388`, based on
`c50690d`; it is not part of `live` and has not been pushed. The same edits
remain uncommitted in the `C:\Users\quote\QuoteXbert-ai-qa` worktree. The
unrelated pre-existing marketplace isolation test edit is also still
uncommitted and was not included in the checkpoint branch.

The WIP proposes a manually shared 24-hour bearer link, not identity
verification or automatic communication. TypeScript passed on the WIP, but
focused API and UI tests and feature review have not been completed. Do not
deploy or enable it: distributed public endpoint protection, fragment exposure
to third-party scripts, React Strict Mode behavior, outstanding links across
gate disable/re-enable, real database concurrency and its proposed SQL all
require review. No production migration is authorized.

Tomorrow, first preserve the existing dirty worktree and consult
[DEVELOPMENT-HANDOFF.md](./DEVELOPMENT-HANDOFF.md) for the exact continuation
and validation steps. Complete the missing project-management and Passport
capabilities before moving to the next genuinely missing feature. The sections
below remain the authoritative detailed inventory of outstanding features and
activation blockers, including the deferred image, affiliate, content,
contractor billing and AI work.

## Project management and Renovation Passport — development classification 2026-12-10

| Capability | Classification | Existing foundation / remaining work |
| --- | --- | --- |
| Project timelines and progress | **PARTIAL / DEFAULT OFF** | Homeowners can maintain private dates, notes and their own progress on existing Saved Projects when `SAVED_PROJECT_MILESTONES_ENABLED` and `SAVED_PROJECT_MILESTONES_DATABASE_READY` are explicitly enabled after the [SQL proposal](./proposals/saved-project-milestones.sql) is reviewed and applied. Behind the additional `JOB_PROJECT_TIMELINE_LINK_ENABLED` gate, a homeowner can explicitly create a linked Saved Project for an assigned job that does not already have one; the job's descriptive fields are copied, not its photos. Existing linked projects are reused. The same milestone records and editor also support contractor-owned private customer projects behind their existing CRM/project gates, `CONTRACTOR_CUSTOMER_PROJECT_MILESTONES_ENABLED` and the milestone database-ready gate. Contractor entries are private to the contractor; they are not sent to customers and do not confirm completion. Neither manual timeline requires AI or a subscription. Shared workflows beyond the explicitly shared assigned-job milestones remain outstanding. |
| Project completion confirmation | **IMPLEMENTED / DEFAULT OFF / PRODUCTION UNVERIFIED** | The existing assigned-job flow lets the hired contractor mark work complete and the homeowner confirm it through existing lead endpoints and job/chat interfaces; the homeowner confirmation unlocks only the existing marketplace review/rating workflow. Contractor-owned private Saved Projects now have their own completion-request history, completed-on date, optional contractor notes, customer confirmation or deficiency response, and an expiring one-use manually shared link. Requests are version-bound, revocable and single-pending per project; customer response is atomic. Private completion does not duplicate marketplace reviews or trigger payment, AI use or messages. Homeowner-confirmed marketplace completion dates are shown in the existing owner-controlled property-history view only for projects explicitly linked to that property. Private contractor records are never written into homeowner property history through an identity-unverified link. Keep private completions off pending review/approval of [their SQL proposal](./proposals/contractor-private-project-completions.sql), verified database recovery, distributed rate limiting, correct CRM/project/database-ready gates, a fresh `CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_LINK_EPOCH`, and review of global-script token exposure. |
| Milestone confirmations | **IMPLEMENTED / DEFAULT OFF / PRODUCTION UNVERIFIED** | For a posted Saved Project with an assigned contractor, a homeowner can explicitly share an individual milestone and its notes. Either participant can separately confirm the current completed version; edits invalidate confirmations. Access is tied to the assigned contractor and the current job version; any job update invalidates sharing until explicitly re-shared. Separately, a contractor can manually issue an expiring one-use confirmation link for a completed milestone in their own private customer project. Link creation and revocation are contractor/customer scoped; active duplicates are blocked; milestone, project and customer edits invalidate the link; an atomic compare-and-set permits only one confirmation. A UUIDv4 epoch invalidates prior links when rotated. The bearer does not verify identity, send a message, close a job or authorize payment. This path requires the default-off `CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_ENABLED`, `CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_DATABASE_READY`, `CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_RATE_LIMIT_READY` and fresh `CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_LINK_EPOCH` in addition to existing private CRM/project/milestone gates. The [SQL proposal](./proposals/contractor-private-milestone-confirmations.sql) is unapplied; production readiness requires reviewed/approved schema and distributed rate limiting for management and public endpoints. Real PostgreSQL concurrency and production behavior remain unverified. |
| Change orders | **PARTIAL / DEFAULT OFF / PRODUCTION UNVERIFIED** | The existing assigned-job workflow remains participant-scoped and records requests without amending a contract, changing a quote, initiating payment or sending a message. The same `JobChangeOrder` model and shared UI now also support contractor-owned private projects: scope, signed project-price adjustment, non-negative materials/labour estimates and signed timeline days; requests remain in the existing project history, and only a customer holding a manually shared bearer link can approve or reject. Links are hashed, single-use, expire after 24 hours, can be revoked, and are invalidated by project/customer edits or a rotated UUIDv4 epoch. Archived projects are read-only. Link holders are not identity-verified; approval records a response only and does not amend a contract or confirm revenue. Private-project finance separates the sum of customer-approved price adjustments (and flags approvals with no specified amount) from actual manually recorded revenue; the existing quoted value remains a planning figure. Manual workflows are free and use no AI credits. Keep off unless the existing `JOB_CHANGE_ORDERS_ENABLED` / `JOB_CHANGE_ORDERS_DATABASE_READY`, private CRM/project gates, `CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_ENABLED`, `CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_DATABASE_READY`, `CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_RATE_LIMIT_READY` and fresh `CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_LINK_EPOCH` are all satisfied. The base [marketplace SQL proposal](./proposals/job-change-orders.sql) and dependent [private-project extension proposal](./proposals/private-project-job-change-orders.sql) are unapplied. Production use requires explicit migration approval, history/recovery review and verified distributed rate limiting. Real PostgreSQL concurrency, contract integration, identity verification, automatic notifications and production behavior remain unverified; no automatic external communications are sent. |
| Progress photos and centralized documents | **PARTIAL / DEFAULT OFF** | Existing Saved Project photos and visualizer concepts are private; contractor receipts remain in contractor finance records. Published-job photos can be visible to contractors with marketplace access, not just the hired contractor; the job editor warns homeowners and rejects stale in-progress photo changes. Separately gated property-level private file storage prepares owner-uploaded invoices, receipts, warranties, maintenance documents and before/progress/after photos, optionally dated and linked to an owned project currently assigned to the property. A homeowner can explicitly share an individual project photo with the currently assigned contractor, using `JOB_PROGRESS_PHOTOS_ENABLED`, `JOB_PROGRESS_PHOTOS_DATABASE_READY` and the dependent [SQL proposal](./proposals/job-progress-photo-shares.sql). Both participants can see dated shared photos and download originals; the homeowner can stop sharing, but downloaded copies cannot be recalled. With the additional default-off `JOB_PROGRESS_PHOTO_CONTRACTOR_UPLOADS_ENABLED` gate and private-file reconciliation enabled, the homeowner can expressly allow the assigned contractor to add photos to the homeowner's private project files. Permission is revocable; uploads are not messages and use no AI credits. Access and permission are tied to the current job version; changes require explicit re-sharing or renewed permission. Homeowners can re-share existing photos after job completion. Moving/unlinking the project's property revokes shares and upload permission. The property list orders dated items by date; a saved-project panel filters to the project's current property. Files remain with the original property if a project moves; deleting a project clears its link without deleting the file. It uses the existing private Blob store, validates image data and PDF headers, and serves private originals as downloads; PDFs are not malware-scanned. Labels and dates are participant assertions, not verified evidence. Actual production storage verification remains outstanding. Do not equate AI concepts with completed-work photos. |
| Appointments, quotes and messaging | **PARTIAL** | A posted homeowner Saved Project can show its existing owner-scoped job quotes, completion state and reuse the assigned-job appointment panel and messages link. Appointment availability remains gated; private contractor project appointments stay separate. Cross-party project records and a unified contractor project view remain outstanding. |
| Renovation Passport and properties | **PARTIAL / DEFAULT OFF** | A private owner-created property organizer can label properties and link existing homeowner Saved Projects when `HOMEOWNER_PROPERTIES_ENABLED` and `HOMEOWNER_PROPERTIES_DATABASE_READY` are enabled after the [SQL proposal](./proposals/homeowner-properties.sql) is reviewed and applied. Separately gated manual renovation, maintenance and future-plan history records with optional dates, contractor names and CAD amounts require `HOMEOWNER_PROPERTY_RECORDS_ENABLED`, `HOMEOWNER_PROPERTY_RECORDS_DATABASE_READY` and the dependent [SQL proposal](./proposals/homeowner-property-records.sql). Amounts may optionally be labelled actual, estimated or unspecified behind `HOMEOWNER_PROPERTY_RECORD_COST_BASIS_ENABLED`, `HOMEOWNER_PROPERTY_RECORD_COST_BASIS_DATABASE_READY` and the additional [SQL proposal](./proposals/homeowner-property-record-cost-basis.sql). Labels and records remain owner assertions, not verified accounting. An old client changing an amount without a classification clears its label rather than guessing; edits that leave the amount unchanged preserve it. With `HOMEOWNER_PROPERTY_RECORD_PROJECT_LINKS_ENABLED`, `HOMEOWNER_PROPERTY_RECORD_PROJECT_LINKS_DATABASE_READY` and the dependent [SQL proposal](./proposals/homeowner-property-record-projects.sql), owners can explicitly link each history entry to an owned project assigned to the same property and view linked history from that project. Moving or unlinking the project removes these associations, not the underlying history. The separately gated property-file preparation requires `HOMEOWNER_PROPERTY_DOCUMENTS_ENABLED`, `HOMEOWNER_PROPERTY_DOCUMENTS_DATABASE_READY` and the dependent [SQL proposal](./proposals/homeowner-property-documents.sql). Uploads additionally require the gated storage reconciliation described below. Do not enable until private storage cost/configuration and retention are approved, real recovery/account-deletion behavior is verified, and the migration is separately approved. Documents must be removed before deleting a property; deletion of the property otherwise removes history and associations, not projects. Labels are not proof of property ownership. Verified contractor/cost history, portability and a complete permanent Passport remain to build. |
| Unified assistant | **PARTIAL** | The existing assistant provides role-aware model guidance and free no-model navigation. Homeowners can reach the Quick Estimator, contractor directory, job posting, quote comparison, estimates and Saved Projects; contractors can reach the Virtual Office, profile/categories, job board, quote workspace, customers, appointments, finances/receipts and AutoPilot. Navigation is handled before model use and does not spend AI credits; photo attachments are not silently discarded. The API prompt guides homeowners to use only supplied budget values and compare quotes for the same project, and clarifies that contractor financial records are manual, not complete profit or tax accounting. The assistant cannot inspect or confirm records and does not claim that the organizer is a complete Passport. |

Focused mocked authorization/lifecycle and mobile UI tests for both increments,
assistant validation and TypeScript passed locally; Prisma schema validation and client generation
used a nonconnecting placeholder URL. The SQL proposals are **not applied**,
the feature flags are **not enabled**, and database concurrency, real storage,
production deployment and end-to-end behavior remain unverified. Draft PRs and
branch history reviewed for these capabilities contained no identified
alternative implementation. Paid AI, billing and external communications remain
disabled. The pre-existing unstaged marketplace isolation test remains untouched.
The posted-project activity panel and appointment-error display also passed
focused mocked browser checks and existing appointment policy checks; the
connected production journey has not been verified.
The photo-only job update path passed focused mocked ownership, confirmation,
stale-write and mobile editor checks and TypeScript locally; real object storage
and production behavior are unverified.
Property files passed mocked owner-isolation, file-type, upload/delete-failure and
mobile UI checks, and TypeScript locally. No Blob store was contacted and no
migration applied. A detached object registry now tracks pending uploads and
repeatedly retries cleanup of interrupted or removed files, including late
uploads; removing a file queues cleanup rather than guaranteeing immediate
physical deletion. Uploads and queued removal require
`HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_ENABLED` and the existing
authenticated receipt-reconciliation endpoint to be operational; isolated
previews additionally require `QUOTEXBERT_PREVIEW_ISOLATED` and
`HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_PREVIEW_ENABLED`. No schedule was
added or enabled. A verified Clerk `user.deleted` webhook now persists a
property-file erasure marker and deactivates both supported user-ID forms in one
transaction; cleanup removes matching document records, queues their files and
rechecks for late writes. Ordinary account suspension does not queue erasure.
Markers retain the Clerk ID and detached file registry indefinitely for retry;
their retention/cost policy needs approval. Full account-wide erasure is not
implemented by this file-specific workflow. The database-ready flag must stay
set while any such files exist, including when uploads are disabled, so deletion
webhooks can queue cleanup. Real webhook, storage/database concurrency, platform
upload-size, recovery and account-erasure verification remain activation
blockers.
Optional project links and dated ordering are prepared in the same unapplied file
proposal; mocked ownership and mobile selection checks and TypeScript passed.
Real database ordering, assignment races and storage remain unverified.
The project-filtered panel also passed mocked scoped-list and mobile interaction
checks; it does not transfer files. Contractor access requires an explicit,
separately gated photo share.
Private contractor milestones passed mocked scope/isolation, lifecycle and
mobile checks alongside the existing homeowner and shared-milestone checks.
Real database and production behavior remain unverified.
The homeowner-initiated job-to-project link passed mocked ownership,
existing-link, changed-job, simulated unique-conflict and mobile confirmation
checks. Creation uses a serializable transaction and the existing unique job
link rather than reconnecting an existing project. Actual concurrent linking
and real database behavior remain unverified; no photos are copied.
Shared photos reuse the existing private files and reconciliation; they do not
copy objects or send messages. Mocked participant, property, stale-job and
revocation checks passed. Contractor uploads and permission changes also passed
focused mocked consent, interrupted-upload and mobile UI checks. Revocation is
locked against the upload claim and finalization, but real PostgreSQL locking
has not been verified. Pending metadata created before an interrupted upload is
visible to the homeowner for removal; uncertain file uploads are handled by the
existing object registry and cleanup. The database-ready flag must stay set
while shares or upload permissions exist, including if sharing is disabled, so
property moves can revoke them.
Real PostgreSQL concurrency, Blob storage and production behavior remain
unverified; the dependent SQL proposal is unapplied.
The separate optional cost-basis table avoids adding a default-selected scalar
to existing property-history records. A saved classification is displayed only
for its recorded version. The cost-basis database-ready flag must stay set while
classifications exist, including if its UI gate is turned off, so legacy edits
can preserve or clear them correctly. Focused mocked ownership, legacy edit,
amount-label and mobile tests plus TypeScript passed; actual PostgreSQL
transactions, migration and production behavior remain unverified.
Project-linked property history passed mocked ownership, property assignment,
filtered listing and mobile interaction checks. The project-link database-ready
flag must stay set while associations exist, including if its UI gate is off,
so property moves can remove them. Real database concurrency and production
remain unverified; its SQL proposal is unapplied.
An owner-only, default-off JSON property **summary** is prepared behind
`HOMEOWNER_PROPERTY_EXPORT_ENABLED`. It identifies gated sections it cannot
include and lists selected project, history and private-file metadata; the
download does not contain file contents, photographs, quotes, appointments or
messages, is not importable, and is not a complete backup. It fails explicitly
above 1,000 entries per section or 5 MB instead of silently truncating. Mocked
ownership, gate, output-shape, size-limit and mobile download checks and
TypeScript passed; real database snapshots, large exports, browser behavior in
production and complete Passport portability remain unverified.
The shared-photo and property-history assistant shortcuts passed focused
no-model/no-credit and attached-photo checks; guidance does not enable these
gated capabilities or access their records.

## Contractor Virtual Office — current capability review

This phase supersedes the earlier image, affiliate and content priorities;
their remaining limitations stay recorded below. No production migration,
paid AI, unapproved billing or automatic external communication is enabled.

| Requested capability | Classification | Existing foundation / remaining work |
| --- | --- | --- |
| AutoPilot responses, qualification, trades, service area, availability and rates | **PARTIAL / DISABLED** | Existing opt-in runner uses settings, profile, category and business hours. Labour rates are saved in existing settings; contractor-configured material prices now use a separate private, default-off catalog and the existing free preliminary calculator. An explicit Ontario city allowlist and manual handoff are prepared behind separate gates; the profile radius is not distance-verified or enforced. Retain existing credit and spending gates. |
| Preliminary estimates, approval and takeover | **PREPARED / DEFAULT OFF** | Existing task-specific approvals create unsent private quote drafts only after the contractor explicitly approves the maximum prepaid-credit charge. Estimates now include configured material-rate lines and preserve labour/material totals in the existing quote model; only listed catalog IDs/prices are accepted, and contractors review before sharing. Per-conversation takeover remains in place. Real database concurrency and production remain unverified. |
| Separate prepaid AI credits | **IMPLEMENTED / DISABLED** | Existing AI wallet and meter are separate from lead credits; retain existing gates and do not activate billing. |
| Private customer records, external inquiries, notes, status and follow-ups | **PARTIAL / DEFAULT OFF** | Private manual, external and linked-project records, one-use inquiry links, editable summary notes, dated note history, status, follow-up dates, gated in-app reminders and private projects are prepared; external-provider integration and database-backed verification remain outstanding. |
| Appointment calendar and confirmations | **PARTIAL / GATED** | One contractor calendar combines assigned marketplace jobs and private customer appointments, with monthly pagination, optional private-project links, rescheduling, manually shared customer-confirmation links, manual confirmation and calendar export. Real database concurrency checks remain outstanding. |
| Quote follow-up reminders | **PARTIAL / DEFAULT OFF** | Quote-specific dates, private notes, a manually checked dashboard queue and scheduled in-app contractor reminders are prepared. Real database concurrency and scheduled delivery verification remain outstanding; no customer message is sent. |
| Receipt photos, extraction and manual expenses | **PARTIAL / DEFAULT OFF** | Manual expenses, editable receipt details and one private original photo per expense are prepared. Experimental local recognition and separately gated, user-approved AI suggestions require review before saving. Real AI, storage and wallet verification remain outstanding. |
| Job profitability and actual revenue | **PARTIAL / DEFAULT OFF** | Assigned jobs have existing quote values and a saved planning selection; private customer projects have a manually entered planning value. Both support recorded revenue, actual and planned costs and separate recorded and estimated profit calculations behind gates. Complete actual profit remains missing; quoted amounts are never assumed received. |
| Unified assistant and contractor dashboard | **PARTIAL** | The existing dashboard and QuoteXbert AI assistant provide gated office guidance, including no-AI navigation shortcuts for customers, appointments, finances and AutoPilot. The assistant cannot inspect private records or operate these workflows. |

Open draft PR #30 contains contractor credit/reward and subscription changes,
not the missing CRM, appointment calendar, expenses or profitability system;
draft PR #25 has no matching office feature paths. Do not import its parallel
wallet or activate billing. Statuses are code classifications, not claims of
production activation or end-to-end verification.

### AI credits and free manual office — current continuation

The existing CRM and finance authorization helpers require feature/database
readiness, an active contractor and ownership or assignment, not a subscription
or AI credits. The appointment readiness gates do not depend on AI credits.
This is a targeted code finding, not verification of every office route or
production configuration. The manual preliminary labor calculator now accepts
one-off hourly and minimum callout rates when saved AutoPilot rates cannot be
loaded; the calculation remains local, unsent and uncharged. Focused mocked
browser, CRM and finance tests and TypeScript passed; production is unverified.
With AI-spending and proposed-subscription flags explicitly off, focused mocked
checks also passed for customer records, private and job appointments,
job/private-project finances, saved planning quotes and the manual calculator.
Marketplace lead access remains a separate existing entitlement and is not
evidence that private office tools require a subscription.

The existing prepaid meter now accepts one optional second model, with the six
`AI_PREPAID_ALTERNATE_*` credit and USD provider-cost rate variables and
`AI_PREPAID_ALTERNATE_METER_MODEL`. Existing primary variables are unchanged.
Both models use the same configured daily/monthly limits and input-token cap;
incomplete model rates and duplicate model names fail closed. Receipt
suggestions use the existing economical-model constant when separately enabled;
routine AutoPilot responses can select it with default-off
`CONTRACTOR_AUTOPILOT_ECONOMICAL_MODEL_ENABLED`, while estimate approvals
retain the existing advanced-model selection. Selected models must have their
own complete meter configuration; no model rates or flags were set. Focused
mocked model-routing and meter tests and TypeScript passed. Real wallet
transactions, cost economics and production remain unverified.

The contractor path of the unified assistant now fails closed when prepaid
credit spending is disabled instead of calling the model unmetered. Before
reservation it returns the calculated maximum; the existing assistant asks
the contractor to approve that maximum and the server recalculates it on
execution. It shows the actual charge and remaining balance after settlement.
Navigation shortcuts still make no AI request. Focused mocked API/UI checks
and TypeScript passed; database-backed charging, restoration and production
are unverified. The standalone contractor quote-draft page now delegates to
that same assistant and wallet. Only an active contractor can use this path;
it shows the maximum credit charge and provider-data consent before generation,
then shows the actual charge and remaining balance. Its editable output is
plain text and must be reviewed; it does not promise a legally complete
contract or fabricate a template when the model is unavailable. Focused
mocked approval, role, output and TypeScript checks passed, but real provider
and wallet behavior remain unverified. The separate older homeowner estimator
is not part of the contractor-wallet flow: it now requires homeowner identity,
the existing global AI gate and daily budget, and a separate default-off
`LEGACY_HOMEOWNER_AI_ESTIMATOR_ENABLED` flag. Anonymous and contractor access
to that legacy endpoint is unavailable. Its selected photos are not analyzed;
the interface now says so. Focused mocked gate checks and TypeScript passed;
do not enable the endpoint or spend on its provider without approval.
The assistant reports failed credit restoration or an uncertain settlement
explicitly and directs contractors to support or credit history rather than
implying a refund. Failure-path tests are mocked.

The older conversation quote generator was a separate unmetered provider path
and could fall back to invented amounts. It now returns an unavailable response
instead of calling a provider. The existing quote builder creates free manual
drafts or opens a private draft from the existing credit-approved estimate
panel; neither path automatically sends a quote. The former instant-send
shortcut was removed. Manual totals with no supplied breakdown no longer invent
a labor/material split. Focused mocked manual, approval, ownership and quote
lifecycle checks and TypeScript passed; production and real wallet behavior
remain unverified.
The existing marketplace-isolation test currently fails a source-text
assertion expecting the removed generator to query a test conversation; that
endpoint now returns 410 without accessing any conversation. The test file
contains unrelated pre-existing local changes and was left untouched.

The existing approved-estimate path now distinguishes a handled failure with a
released reservation from an uncertain settlement or failed release, and tells
the contractor to check history or contact support instead of claiming a
refund. Focused mocked failure checks and TypeScript passed; real transaction
and recovery behavior remain unverified.

Interrupted AI reservations now have a separately gated, authenticated
reconciliation endpoint. It scans bounded batches of reservations at least
15 minutes old and uses the existing idempotent wallet refund; it does not
reissue provider requests or enable AI spending. It reports failed checks and
whether universal-wallet reconciliation was skipped. It requires the existing
prepaid wallet and `CONTRACTOR_AI_CREDIT_RECONCILIATION_ENABLED`; isolated
preview additionally requires the preview-specific gate. Nothing schedules
or enables this endpoint. Operators must investigate skipped wallets, failures
and malformed records. Focused mocked checks cover the gates, stale and current
reservations, invalid records, refunds and retry behavior; PostgreSQL race
behavior, recovery after response loss and production remain unverified.

AutoPilot can now prepare an estimate approval request after a successful
eligible run when the contractor has opted in and the separately default-off
`CONTRACTOR_AUTOPILOT_ESTIMATE_QUEUE_ENABLED` gate and existing AutoPilot,
task-approval, AI spending and per-conversation takeover gates are ready. The
queue request makes no estimate provider call and reserves no estimate credits;
the existing conversation approval shows the maximum, and only explicit
approval starts reservation and generation of a private draft. Automated tasks
recheck the opt-in and takeover under the existing conversation lock before
reservation and settlement. Changed messages and settings invalidate stale
requests; failed, declined or expired requests can be requested again. The
normal AutoPilot reply is a separate AI operation subject to its own existing
gates and charges. Direct automatic quote generation remains blocked. Focused
mocked queue, takeover, retry and TypeScript checks passed; actual provider,
wallet locking, race behavior and production remain unverified. Do not enable
the new gate or automatic external communications without approval.

The existing Revenue Centre now has an unsaved CAD pay-as-you-go scenario
using tracked metered costs, the administrator's exchange-rate, package,
margin, processing-fee and overhead assumptions. It refuses to calculate
when the selected sample has missing recorded costs, pending reservations or
no charged credits, and includes recorded refunded-operation costs. Tracked
costs derive from configured rates and are not reconciled provider invoices;
taxes and costs not entered are excluded. This does not set or approve a price
or activate billing. Focused mocked API/UI and arithmetic tests and TypeScript
passed; real cost data and production remain unverified.

Existing gated administrative AI-wallet adjustments can provide manually
authorized complimentary credits with a visible reason, without a contractor
subscription. Automatic introductory trial grants remain blocked pending
business identity, uniqueness and prior-trial verification. No introductory
amount, automatic grant or billing has been approved or enabled.

Remaining AI-phase work: verify all standard manual paths; verify and safely
operate private receipt extraction and AutoPilot estimates with real storage
and wallet transactions; verify transparent costs, settlement and restoration across all AI
actions; review trial eligibility and grant controls; and verify CAD economics
against actual provider costs and explicitly approved margins. Existing packages are
development proposals, not approved prices. Do not enable AI spending,
billing, automatic external communication or production migrations. Do not
start the next major feature as if this AI phase were complete.

### Private contractor customers — prepared, not enabled

The existing contractor dashboard links to private customer records. Active
contractors can prepare manual or externally acquired contacts, or link a
record to an owned, non-seeded QuoteXbert project conversation. Contact
details, one editable notes field, status and a follow-up date are private
to the owning contractor; linked project history uses existing conversations.
No messages or reminders are sent. External inquiries can also be prepared
through the separately gated one-use links described below.
The page shows up to 20 overdue or seven-day follow-ups for new and active
customers; this is a manually checked list, not a notification scheduler or
quote-specific reminder. The customer list loads 100 records at a time; the
appointment selector uses the same pagination. Saving or refreshing returns
to the first page. Concurrent customer edits can change the ordering, so reload
to see changes that move before the cursor.
The assistant provides navigation and advice only and does not access customer
records. Signed-in contractors can use explicit office-navigation prompts or
suggested actions without an AI call or credit charge; an attached photo still
follows the normal AI request and credit-confirmation path. Destinations may
remain unavailable under their individual gates. Focused mocked assistant
checks and TypeScript passed; production is unverified.

The API requires `CONTRACTOR_CRM_ENABLED` and
`CONTRACTOR_CRM_DATABASE_READY`; non-production additionally requires
`QUOTEXBERT_PREVIEW_ISOLATED` and `CONTRACTOR_CRM_PREVIEW_ENABLED`. All
remain off. The [SQL proposal](./proposals/contractor-customers.sql) is
unapplied. Focused mocked API and browser checks, Prisma validation and
TypeScript passed; real database, concurrent duplicate and production checks
have not been performed. Before activation, review the proposal and migration
history, verify a recoverable backup, obtain explicit production schema
approval and test in an isolated environment. This increment does not
complete the contractor virtual office.

### Private customer note history — prepared, not enabled

The existing customer page can show dated notes on demand, separate from the
editable customer summary. Contractors can add and explicitly delete notes;
none is sent externally. History loads 100 notes at a time, newest first.
The CRM gates plus default-off `CONTRACTOR_CUSTOMER_NOTES_ENABLED` and
`CONTRACTOR_CUSTOMER_NOTES_DATABASE_READY` are required. The
[SQL proposal](./proposals/contractor-customer-notes.sql) is unapplied and
depends on the customer proposal; deleting a customer cascades its dated notes.
Focused mocked API/browser tests, Prisma validation and TypeScript passed.
Real database locking, cascade behavior and production remain unverified.
Review schema and migration history, verify a recoverable backup and obtain
explicit approval before production DDL.

### External inquiry links — prepared, not enabled

The existing private customer page can create a one-use, 24-hour link for a
contractor to share manually. A consenting customer can submit contact details
and an inquiry directly into that contractor's existing CRM as a new external
record. Optional trade, project municipality and preferred timing are saved
with the inquiry in the customer's private notes; they are customer-provided,
not verified or automatically matched to the contractor's service area.
Focused mocked API/browser checks and TypeScript passed; production is
unverified. No provider integration, duplicate matching or automatic customer
message is supplied. An optional private in-app alert is prepared behind
default-off `CONTRACTOR_CUSTOMER_INQUIRY_NOTIFICATIONS_ENABLED`; it is created
in the same transaction as the customer record and contains no customer
details. It sends no email or external message. The contractor can revoke all unused links; creation is
limited to 10 per contractor per rolling 24 hours. Links are bearer secrets,
shown only once and stored as hashes; possession permits one submission.
The fragment is removed from the browser address on opening, so reloading
requires the original link. Submissions require consent but do not yet retain
a separate identity-verification record. A prepared schema extension records
the server receipt time and consent version on the newly created customer in
the same transaction as link consumption. Version `inquiry-share-v1` means:
“I agree to share these details with the contractor for this inquiry.”
This records an asserted agreement for this inquiry only, not verified
identity or marketing consent. The owning contractor can see the recorded time
and known wording in the CRM when the consent database-readiness flag is on;
unknown versions are not interpreted.

The CRM gates and `CONTRACTOR_CUSTOMER_INQUIRIES_ENABLED`,
`CONTRACTOR_CUSTOMER_INQUIRIES_DATABASE_READY`,
`CONTRACTOR_CUSTOMER_INQUIRIES_CONSENT_DATABASE_READY` and
`CONTRACTOR_CUSTOMER_INQUIRIES_RATE_LIMIT_READY` must all remain off until
the [SQL proposal](./proposals/contractor-customer-inquiry-links.sql) and
CRM schema are approved and installed. Existing customer tables also need the
unapplied [consent upgrade](./proposals/contractor-customer-inquiry-consent-upgrade.sql).
The rate-limit flag is only an
operator readiness gate, **not an implementation of distributed abuse
protection**. Before activation, implement and verify reliable public
endpoint rate limiting, review privacy/consent and third-party script access
to URL fragments, and implement retention/cleanup for link records. Review
migration history, verify a recoverable backup and obtain explicit approval
before production schema changes. Focused mocked API/browser checks and
TypeScript passed; real database transactions, concurrency and production
are unverified.

### Contractor calendar and private scheduling — prepared / gated

The contractor dashboard links to one month calendar and list of up to 100
upcoming requested or confirmed appointments across assigned, non-seeded
marketplace jobs and private customers. Job entries use the existing
job-specific controls. For private customers, contractors can schedule a site
visit, project work or other appointment; reschedule; manually record a confirmation
received separately; cancel; and download an iCalendar event. Rescheduling resets
the recorded confirmation and requires the customer to confirm the new time
separately. No private
appointment message is sent. The customer selector loads CRM records 100 at a
time. The calendar displays upcoming
events in the selected month using device-time month boundaries, loading 100
at a time across marketplace and private appointments. Counts reflect loaded
appointments; refreshing after changes returns to the first page. Concurrent
inserts or rescheduling may require a refresh to see changes before the cursor.
Focused mocked API/browser checks and TypeScript passed; production and real
database behavior are unverified.

Private appointments extend the same calendar and conflict-check policy using
a separate internal record type because existing marketplace appointments
require a real job and homeowner. New marketplace and private appointments, and marketplace
confirmations, check both types inside serializable transactions when private scheduling is enabled;
the existing marketplace schema remains unchanged. This is not a second
dashboard or scheduling workflow.

Private customer self-confirmation is prepared through a separately gated,
short-lived signed link the contractor must share manually. The customer can
review the date and confirm; a confirmation or appointment change invalidates
the link, and no external message is sent. A private contractor in-app alert
is prepared behind default-off `CONTRACTOR_CUSTOMER_CONFIRMATION_NOTIFICATIONS_ENABLED`;
it is written transactionally with confirmation and contains no customer
details. Possession of the
link is the authorization; it is not identity verification. Links expire within
24 hours or at the appointment time. The contractor must refresh the calendar
to see a customer confirmation; the optional alert links to it. The link
fragment is removed on opening. Focused mocked API tests and TypeScript
passed; transaction behavior and production remain unverified.

Marketplace scheduling retains `JOB_APPOINTMENTS_ENABLED` and
`JOB_APPOINTMENTS_DATABASE_READY`. Private scheduling additionally requires the
CRM flags, `CONTRACTOR_CUSTOMER_APPOINTMENTS_ENABLED=true` and the
[unapplied SQL proposal](./proposals/contractor-customer-appointments.sql),
which depends on the CRM proposal. No flag was enabled. Focused mocked
API/conflict and browser checks, existing appointment policy tests, Prisma
validation and TypeScript passed; real database transactions, concurrent
writes and production behavior remain unverified. Review schema and migration
history, verify a recoverable backup and obtain explicit approval before any
production schema change.

Customer confirmation additionally requires default-off
`CONTRACTOR_CUSTOMER_CONFIRMATION_ENABLED`,
`CONTRACTOR_CUSTOMER_CONFIRMATION_DATABASE_READY` and
`CONTRACTOR_CUSTOMER_CONFIRMATION_RATE_LIMIT_READY`, plus a securely managed
64-hex-character signing secret in `CONTRACTOR_CUSTOMER_CONFIRMATION_SECRET`.
The readiness flag is not an implementation of distributed rate limiting:
implement and verify public endpoint protection, review fragment access by
third-party scripts and configure the secret securely before activation.
The [appointment proposal](./proposals/contractor-customer-appointments.sql)
includes the revision field; an older isolated table also needs the
[review-only upgrade](./proposals/contractor-customer-appointment-confirmation-upgrade.sql).
Keep the database-ready flag on while appointment changes are possible after
the upgrade; otherwise disable confirmations and rotate the signing secret
before re-enabling, so old links cannot become valid again. Mocked API and
browser checks and TypeScript passed; real database concurrency, secret
deployment, rate limiting and production are unverified.

### Quote follow-ups — prepared, not enabled

Contractors can prepare a private date and note on an owned, non-seeded
project quote and manually check up to 20 overdue or seven-day follow-ups
from the existing dashboard. The queue links back to the quote and omits
private notes. A separately gated daily check can create an in-app contractor
notification when a follow-up is due; it sends no customer message or email.
`CONTRACTOR_QUOTE_FOLLOWUPS_ENABLED` and
`CONTRACTOR_QUOTE_FOLLOWUPS_DATABASE_READY` are default off and require
the CRM gates. Reminders additionally require default-off
`CONTRACTOR_QUOTE_FOLLOWUP_REMINDERS_ENABLED` and
`CONTRACTOR_QUOTE_FOLLOWUP_REMINDERS_DATABASE_READY`. The existing daily
contractor follow-up cron processes at most 100 due items per run; each due
date is claimed transactionally with its notification, and changing the
date can produce a new reminder. It does not expose private notes in the
notification. The [SQL proposal](./proposals/contractor-quote-follow-ups.sql)
is unapplied; an isolated table built from the older proposal also needs the
[review-only upgrade](./proposals/contractor-quote-follow-up-reminders-upgrade.sql).
Focused mocked API, reminder and browser checks, the targeted existing cron
test, Prisma validation and TypeScript passed; actual cron delivery, real
database concurrency and production remain unverified. A broader existing
cron authorization test still fails because its expected route list includes
three unscheduled content routes. Review schema and migration history, verify
a recoverable backup and obtain explicit approval before production changes.

### Conversation AutoPilot takeover — prepared, not enabled

The existing contractor conversation page can pause and later allow AutoPilot
for one conversation, independently of other conversations. When the gate
is enabled, the runner checks the pause before starting and locks the same
state in its serializable final transaction before committing a draft or
reply. A response committed before takeover may still appear; an in-flight
provider request may already have incurred costs before its result is blocked.
Taking over sends no message, and allowing AutoPilot does not itself enable
the global setting, AI or spending.

The existing AutoPilot database gates and default-off
`CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_ENABLED` and
`CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_DATABASE_READY` flags are required;
outside production, `QUOTEXBERT_PREVIEW_ISOLATED` and
`CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_PREVIEW_ENABLED` are also required.
The [SQL proposal](./proposals/contractor-autopilot-conversation-pauses.sql)
is unapplied. Disable global AutoPilot before disabling the takeover gate:
when the gate is off the runner preserves legacy behavior and does not read
stored pauses. Focused mocked API, runner and browser checks, Prisma validation
and TypeScript passed; real database locking/concurrency and production are
unverified. Review schema and migration history, verify a recoverable backup
and obtain explicit approval before any production schema change.

### AutoPilot service cities — prepared, not enabled

The existing contractor settings page can prepare an explicit list of 1–30
Ontario service cities. When the separate service-area gate is enabled,
AutoPilot hands off unknown, non-Ontario or unlisted project locations before
generation. Matching ignores case and repeated whitespace but does not infer
aliases or distances. It rechecks and locks the list and project location
before committing a draft or reply. The existing profile radius remains
informational and is not enforced; city matching is not a radius calculation.
No messages or paid calls are enabled by saving the list.

The existing AutoPilot database gates and default-off
`CONTRACTOR_AUTOPILOT_SERVICE_AREAS_ENABLED` and
`CONTRACTOR_AUTOPILOT_SERVICE_AREAS_DATABASE_READY` flags are required;
outside production, `QUOTEXBERT_PREVIEW_ISOLATED` and
`CONTRACTOR_AUTOPILOT_SERVICE_AREAS_PREVIEW_ENABLED` are also required.
The [SQL proposal](./proposals/contractor-autopilot-service-areas.sql) is
unapplied. Disable global AutoPilot before disabling this gate; when off, the
runner preserves legacy behavior and does not enforce the list. Focused
mocked API, runner and browser checks, Prisma validation and TypeScript
passed; real database locking/concurrency and production are unverified.
Review schema and migration history, verify a recoverable backup and obtain
explicit approval before any production schema change.

### Private customer follow-up reminders — prepared, not enabled

The existing daily contractor follow-up cron can create an in-app notification
for an active contractor when a private customer's follow-up is due and the
customer status is new or active. It processes at most 100 per run and claims
each customer/date transactionally with the notification; the notification
contains no customer name, contact details or private notes. It does not send
email or customer messages. The CRM gates plus default-off
`CONTRACTOR_CUSTOMER_FOLLOWUP_REMINDERS_ENABLED` and
`CONTRACTOR_CUSTOMER_FOLLOWUP_REMINDERS_DATABASE_READY` are required.
The [customer proposal](./proposals/contractor-customers.sql) is unapplied;
an isolated database created from the older proposal also needs the
[review-only upgrade](./proposals/contractor-customer-follow-up-reminders-upgrade.sql).
One notification is created per stored follow-up timestamp: moving a date away
and then back to the same timestamp will not create another reminder unless a
different timestamp was reminded in between. The daily cron is not an
exact-time delivery service. Focused mocked checks and TypeScript passed; real
database concurrency, cron delivery and production remain unverified. Review
schema and migration history, verify a recoverable backup and obtain explicit
approval before any production schema change.

### Private customer projects — prepared, not enabled

The existing saved-project model now supports contractor-owned CRM customer
projects without inventing a homeowner account or creating a second project
system. Contractors can privately create, edit and archive project descriptions
for their own customers; the API does not publish to the job board. It lists
up to 100 recently updated projects per customer. Photos and quote documents
are not linked yet. Separately gated appointments, financial entries and an
independently entered planning value are described below.
The existing CRM gates and default-off `CONTRACTOR_CUSTOMER_PROJECTS_ENABLED`
and `CONTRACTOR_CUSTOMER_PROJECTS_DATABASE_READY` flags are required. The
[SQL proposal](./proposals/contractor-private-saved-projects.sql) is unapplied;
it makes the existing homeowner reference nullable, enforces exactly one
owner, prevents publishing private projects and cascades customer deletion.
Existing homeowner queries exclude the new column while the upgrade is absent.
Focused mocked API/browser and homeowner access checks, Prisma validation and
TypeScript passed; actual SQL execution, database concurrency and production
are unverified. Review this schema change and migration history, verify a
recoverable backup and obtain explicit approval before production DDL.

### Private project appointments — prepared, not enabled

The existing private customer calendar can optionally link a new site visit,
project-work appointment or other appointment to one of that customer's active
private projects. The owning contractor can see the project title in the
calendar; rescheduling retains the link. Creating or rescheduling an
appointment sends no customer message. Existing customer-appointment and
private-project gates plus default-off
`CONTRACTOR_CUSTOMER_PROJECT_APPOINTMENTS_ENABLED` and
`CONTRACTOR_CUSTOMER_PROJECT_APPOINTMENTS_DATABASE_READY` are required.
The [SQL proposal](./proposals/contractor-private-project-appointments.sql) is
unapplied; deleting a linked project clears the appointment's link. The API
checks the project and customer belong to the same contractor and fails closed
if an inconsistent stored link is read; the proposed foreign key does not
itself enforce that cross-customer invariant. Focused mocked API/browser,
confirmation and calendar-conflict checks, Prisma validation and TypeScript
passed. SQL execution, real database concurrency and production are unverified.
Review schema and migration history, verify a recoverable backup and obtain
explicit approval before production DDL.

### Private job financial entries — prepared, not enabled

The existing accepted-jobs list links to a private per-job screen for currently
assigned, non-seeded marketplace jobs. Contractors can manually add and edit
CAD revenue received and actual or planned materials, labour, subcontractor
or other expenses. Planned costs are stored separately from actual entries.
Amounts use integer cents; totals cover all entries even if the visible list is
limited to 200. The screen shows recorded revenue minus recorded expenses as
profit based only on recorded amounts when both are present; it is not a
complete profit or tax calculation. It does not infer revenue from a quote or
send communications. A category comparison shows planned and recorded costs
side by side and the difference so far when both exist; missing amounts are
not treated as zero. Up to 10 existing matching quotes are shown with status
and version; none is automatically selected as the project value. A contractor
can select a quote and compare its rounded value with entered planned costs
for an estimated profit. The additional default-off
`CONTRACTOR_FINANCE_QUOTES_ENABLED` and `CONTRACTOR_FINANCE_QUOTES_DATABASE_READY`
gates prepare saving that selection; the
[SQL proposal](./proposals/contractor-job-finance-quotes.sql) is unapplied.
The saved selection references the current quote rather than a price snapshot;
draft or unaccepted quotes may change, and deleting the quote removes the
selection. Focused mocked API/browser checks, Prisma validation and TypeScript
passed, but real database concurrency and production remain unverified.
Review schema and migration history, verify a recoverable backup and obtain
explicit approval before production schema changes. Manual entries without receipt
photos can be deleted after confirmation; gated receipt removal must first
detach registered photos from entries that have them. It does not yet support
automated extraction or a complete actual profit calculation.
Actual expenses can include manually entered merchant, subtotal and tax values;
the total is entered separately and is the only amount included in expenses.

Private CRM projects can separately use the same financial-entry model and
finance screen behind the finance and private-project gates plus default-off
`CONTRACTOR_CUSTOMER_PROJECT_FINANCES_ENABLED` and
`CONTRACTOR_CUSTOMER_PROJECT_FINANCES_DATABASE_READY`. Contractors can enter
and edit revenue received and actual or planned expenses, delete entries and
save a manual quoted value for estimated profit. The planning value is not a
quote document, is not synchronized with one and is never recorded as revenue.
When AutoPilot settings are available, a contractor can enter estimated hours
to calculate labour using their saved hourly rate and minimum callout.
Contractor-configured CAD material unit prices can be multiplied by manually
entered quantities; optional additional material, subcontractor and other
selling charges can also be added. Tax and markup are not added automatically,
and these customer prices do not create expense entries. The free manual
calculation uses no AI or credits, creates no quote and sends nothing. AI
estimates can use the same private catalog only after separate task approval and
credit reservation; resulting drafts require contractor review. The catalog
requires the unapplied
[material-rate SQL proposal](./proposals/contractor-autopilot-material-rates.sql)
and both default-off material-rate flags before it can be used. Production is
unverified.
Only recorded amounts contribute to actual profit. Private-project receipt
photos use the same private upload and local suggestion workflow as job
receipts, but remain disabled behind the existing receipt gate and additional
default-off `CONTRACTOR_CUSTOMER_PROJECT_RECEIPTS_ENABLED` and
`CONTRACTOR_CUSTOMER_PROJECT_RECEIPTS_RETENTION_READY` flags. The readiness
flag alone does not implement retention. The registry and reconciler described
below are prepared but must be reviewed and verified before enabling uploads.
The original constraint forbids private-project
receipts; a separate [review-only proposal](./proposals/contractor-private-project-receipts.sql)
would remove that constraint after the prerequisites are met. The
[SQL proposal](./proposals/contractor-private-project-finances.sql) is
unapplied and depends on the customer, private-project and finance proposals.
Existing homeowner queries omit the new quoted-value field before the upgrade.
Focused mocked API/browser checks, existing job finance tests, Prisma
validation and TypeScript passed; actual SQL execution, real database behavior
and production are unverified. Review schema and migration history, verify a
recoverable backup and obtain explicit approval before production DDL.
Receipt information is editable before saving; the photo is attached after
the expense is saved. One validated original JPEG, PNG or WebP (up to 5 MB)
can be stored privately per expense, with owner/job or owner/project checks on upload and read.
Replacing photos in one step is not supported. Separately gated removal can
detach a registered receipt, queue it for cleanup and then allow a new upload.
Unregistered legacy photos cannot use this removal path.

The API requires `CONTRACTOR_FINANCES_ENABLED` and
`CONTRACTOR_FINANCES_DATABASE_READY`; non-production additionally requires
`QUOTEXBERT_PREVIEW_ISOLATED` and `CONTRACTOR_FINANCES_PREVIEW_ENABLED`.
No flag was enabled. The [financial SQL proposal](./proposals/contractor-job-financial-entries.sql)
is unapplied. Focused mocked API and browser checks, Prisma validation and
TypeScript passed; real database, concurrent edits and production behavior
remain unverified. Review the migration history, verify a recoverable backup
and obtain explicit approval before any production schema change.
The proposal includes the planned/actual basis; any isolated test database
created from an earlier version of the proposal also needs a reviewed
upgrade for the receipt fields before testing this revision.

Receipt photos additionally require `CONTRACTOR_RECEIPTS_ENABLED=true`,
`CONTRACTOR_RECEIPT_REGISTRY_DATABASE_READY=true` and configured private Blob
storage; no flag or paid service was enabled. The
[registry SQL proposal](./proposals/contractor-receipt-object-registry.sql)
is unapplied. Uploads register a private object before storage and lock its
registry row when attaching it to an expense. An unscheduled, default-off
authenticated reconciliation endpoint can mark unreferenced registered objects
for deletion, including after parent deletion, and preserves any referenced
object. It requires `CONTRACTOR_RECEIPT_RECONCILIATION_ENABLED=true` and,
outside production, `CONTRACTOR_RECEIPT_RECONCILIATION_PREVIEW_ENABLED=true`
plus the isolated-preview gate. Cleanup remains possible with uploads disabled.
Pending uploads have a one-hour initial grace period; deletion tombstones are
retained indefinitely and become eligible for rechecking after one day to
catch a late-completing upload when reconciliation runs.
Each run examines at most 100 due objects; no scheduler was added. This has
ongoing storage/API costs and retains object paths and account IDs after
deletion. Existing unregistered blobs are not reconciled automatically.

Receipt removal is prepared behind default-off
`CONTRACTOR_RECEIPT_REMOVAL_ENABLED`, the applicable receipt gates and the
reconciliation gates. It locks and verifies the registry record, detaches the
photo and queues the registered object for the existing reconciliation
endpoint; it does not delete the expense. Removal does not itself run or
schedule cleanup, and physical deletion is not immediate or guaranteed. A
registered tombstone and identifying paths remain subject to the registry
retention limitation above. Focused mocked API/browser and reconciliation
checks and TypeScript passed; real database locking, storage cleanup and
production remain unverified. Keep removal disabled until the policy,
reconciliation operations and recovery prerequisites below are approved and
verified.

Before activation, approve a retention/deletion policy and associated costs,
inventory any legacy objects, ensure older upload code is no longer serving,
test database locking, failure/retry behavior and actual private storage in an
isolated environment, and verify database and blob recovery procedures. Focused
mocked storage/API and reconciliation checks, Prisma validation and TypeScript
passed; real storage, database concurrency and production are unverified.
Optional browser text recognition can suggest clearly labelled merchant, ISO
date, subtotal, tax and total fields from an attached receipt for review in
the expense form. It omits ambiguous values, never saves automatically, and
requires browser support for the experimental TextDetector API. Contractors
can also paste text recognized by their device for local suggestions without
calling a server; review remains mandatory and manual entry is always available.
The expense form also accepts a local photo for suggestions before saving;
that photo is not uploaded or attached. Attaching the original remains a
separate step after saving and requires the receipt-upload gates.
Mocked browser and parser checks passed; actual device recognition accuracy
and browser availability have not been verified.

Separately, attached receipts can prepare AI suggestions through the existing
private receipt and prepaid credit infrastructure for both assigned jobs and
private projects. The contractor sees the maximum credit charge and explicitly
approves sending the image to the provider; suggestions enter the existing
editable form only on request and are never saved as expense fields automatically. The server
revalidates the receipt and spending settings, reserves credits, meters actual
usage and returns reservations on handled failures. A changed receipt requires
a fresh approval. A proposed short-lived result record is now created in the
same database transaction as credit settlement, allowing the same browser tab
to recover suggestions for up to 24 hours without a second provider call.
Recovery rechecks contractor ownership and receipt version, and remains
available when AI spending is disabled. The existing receipt reconciliation
endpoint deletes expired records in batches when the result database is ready;
records can remain stored beyond expiry until that endpoint actually runs.
AI receipt suggestions are **prepared / default off**, not
production-verified. They require `CONTRACTOR_RECEIPT_AI_ENABLED`, the
existing assistant, receipt, AutoPilot settings and credit-spending gates,
configured economical-model rates, a conservative verified
`CONTRACTOR_RECEIPT_AI_MAX_INPUT_TOKENS`, a configured provider and the global
request limit. They also require the unexecuted
`docs/proposals/contractor-receipt-ai-results.sql` proposal,
`CONTRACTOR_RECEIPT_AI_RESULT_DATABASE_READY`,
`CONTRACTOR_RECEIPT_AI_RESULT_CLEANUP_READY`, and an operationally verified
receipt-reconciliation schedule. No schema, schedule, rates, limits or flags
were enabled. The provider may incur
cost even when a failed or oversized operation is refunded to the contractor.
Focused mocked API/UI and TypeScript checks passed, not real provider, storage
or database tests. Before enabling, review receipt privacy and provider terms,
verify the input bound and retention operations, and test transactional races,
provider billing and interrupted-reservation reconciliation against real
services. Uncertain settlement is reported without promising a refund. Keep this
disabled until these operational requirements are approved and verified.

## Connected content continuation — 2026-12-10

- **Project conversation images — PREPARED / DEFAULT OFF:** The existing
  conversation message flow can now store one validated JPEG, PNG or WebP
  original privately, authorize reads to the exact conversation participants,
  and display an on-demand 960px WebP variant in both conversation interfaces.
  Photo messages do not trigger AutoPilot; an authorized user can open the
  unchanged original. The existing message attachment field is reused.
  Uploads require `CONVERSATION_IMAGES_ENABLED=true` and, in Production,
  `CONVERSATION_IMAGES_LIVE_APPROVED=true`; outside Production they require
  `QUOTEXBERT_PREVIEW_ISOLATED=true` and
  `CONVERSATION_IMAGES_PREVIEW_ENABLED=true`. All remain unset. With uploads
  disabled, the composer still prevents silently dropping a selected image.
  Mocked storage, API authorization, browser and TypeScript checks passed;
  no real upload, database transaction, live delivery or production
  verification occurred. Image sends now retain a request ID across unchanged
  retries and match the original payload before returning an existing message;
  concurrent-conflict handling has mock tests only. Before enabling, verify
  the existing schema, private Blob configuration and real database
  concurrency in an isolated environment, implement a safe
  orphan-retention/cleanup process for failed or concurrent writes and
  conversation deletion, and review storage costs and retention.
- **Affiliate category matching — IMPLEMENTED / LOCAL TESTED:** The shared
  matcher recognizes plural renovation labels such as Kitchens, Bathrooms,
  Living rooms and Decks, as well as the existing `living-room` category ID.
  Existing catalogue verification, approval and link-validation requirements
  still apply. Focused category and safe-link tests and TypeScript passed;
  real catalogue and production behavior remain unverified.
- **Project conversation inbox — IMPLEMENTED / LOCAL TESTED:** The contractor
  dashboard shows up to five recent project conversations with unread messages,
  using the existing authenticated conversation list and links to the existing
  conversation page. Viewing the panel does not send messages or mark them
  read. The conversation page now has an explicit mark-as-read action using
  the existing participant-authorized endpoint; it does not mark them read
  automatically. This is separate from the existing Messages inbox.
  Mocked-browser populated, empty, error, invalid-response and manual
  mark-read checks and TypeScript passed.
  Real account and production behavior remain unverified; this is not a
  complete unified inbox or virtual office.
- **Pending private estimate approvals — IMPLEMENTED / GATED:** The contractor
  dashboard shows up to ten unexpired pending requests from eligible active
  conversations, linking to the existing approval workflow. Viewing the list
  does not generate an estimate or reserve credits. Existing task approval,
  database, AutoPilot, AI and spending gates remain unchanged; disabled
  environments display an unavailable message. Mocked API and browser checks
  and TypeScript passed; database-backed and production behavior remain
  unverified. This does not complete the contractor virtual office.
- **Conversation approval isolation — IMPLEMENTED / LOCAL TESTED:** The
  existing estimate-approval panel now resets when the contractor switches
  conversations, so an earlier conversation's approval cannot remain
  visible while another conversation loads. Approve and decline requests also
  require the task's conversation ID, matching the existing panel's request.
  Mocked API mismatch and browser delayed-switch checks passed; database and
  production behavior remain unverified. Existing AI, approval and spending
  gates remain unchanged.
- **Curated draft worker concurrency — IMPLEMENTED / GATED:** Gated worker
  runs now acquire a PostgreSQL transaction advisory lock before checking
  eligibility, duplicate text and creating a bundle, so concurrent runs of
  this worker are intended to serialize across day slots. Mocked concurrency
  checks passed; the lock SQL also ran in isolated PGlite. Actual
  multi-connection PostgreSQL lock behavior remains unverified. This
  does not prevent concurrent editorial changes or semantic duplicates, and
  no drafting flag or scheduler was enabled.
- **Curated guide-update review — IMPLEMENTED / GATED / SCHEMA UNVERIFIED:**
  Blog Studio now lists pending bundle proposals, lets an administrator
  compare current and proposed content, and requires explicit review and
  confirmation before changing a published article. The content overview
  also lists pending guide updates and catalogue candidates. Approval locks
  and checks the reviewed proposal and article snapshots, validates the
  article fields and bounded bundle section, and records the decision;
  rejection does not change the article. Internal section markers are hidden
  from article rendering, and an unchanged section does not create another
  proposal. Older unbounded proposals must be rejected and recreated; an
  already-published unbounded section cannot be automatically replaced.
  The existing Prisma proposal model has no matching migration in this
  checkout. A [SQL proposal](./proposals/seo-content-update-proposals.sql)
  is **unapplied** and also depends on the existing SEO-event and Inspiration
  schemas. Check actual schema/migration history and recovery, then obtain
  explicit approval before any Production DDL. Existing write gates remain
  unchanged. Local browser, validation and mocked transaction checks passed;
  the proposed table DDL and row-lock SQL also ran in isolated PGlite.
  Prisma/database concurrency, end-to-end account behavior and production
  remain unverified. No article was published or changed by this development.
- **Contractor handoff context — IMPLEMENTED / GATED:** Recent AutoPilot
  dashboard activity now shows its recorded UTC time and, for handoffs, the
  existing recorded reason. These are historical events, not confirmed
  outstanding tasks. Focused mocked-browser checks passed; no automation was
  enabled and production behavior remains unverified.
- **Scheduled content overview — IMPLEMENTED / LOCAL TESTED:** The existing
  overview displays Feed and authorized SEO schedule times in UTC and places
  items with missing or invalid dates under schedule review rather than
  presenting them as scheduled. A displayed time does not activate a
  scheduler or override the existing publication gates. Production behavior
  remains unverified.
- **Business-logo uploads — IMPLEMENTED / LOCAL TESTED:** The existing upload
  route attempts lossless WebP conversion for supported 8-bit sRGB logos
  without embedded metadata and stores it only when smaller. Other logos
  retain their validated original bytes, including images with colour profiles
  or orientation metadata. Dimensions and transparency are not resized;
  homeowner evidence uploads still retain their original bytes. Focused
  pixel, metadata-preservation and upload tests passed; production behavior
  remains unverified.
- **Private photo display sizes — IMPLEMENTED / LOCAL TESTED:** The existing
  authorized private-photo route now also produces a 960px maximum WebP
  display variant. Saved-project cards, job galleries and private upload
  previews offer 480px and 960px candidates; legacy external and local
  previews retain their existing sources. On derivative failure they retry
  the original, which remains unchanged for evidence and analysis. Both
  variants are generated on demand, private and no-store, not precomputed.
  Browser selection and fallback passed with mocked image responses; deployed
  network behavior and production image-quality checks remain outstanding.
- **Contractor office activity — PARTIAL / GATED:** The existing AutoPilot
  dashboard links recent private drafts and handoffs to their corresponding
  authorized conversation, with a mobile back-to-messages control. This is
  recent activity, not an outstanding-work queue: items may already have
  been handled. No AI operation or message is triggered by opening a link.
  Switching conversations is blocked while a message or attachment is unsent
  or a send or enhancement is in progress, preventing recipient mix-ups.
  Focused local checks passed; this does not complete the private office or
  verify the production workflow.
- **Curated content overview — IMPLEMENTED / LOCAL TESTED:** The existing
  dashboard shows unlinked, pending-review curated bundles alongside Feed
  posts and SEO articles awaiting review. Once a bundle is linked to a post,
  the post represents it to avoid duplicate schedule and publication entries.
  The overview uses the existing recent-item limits; it is not a complete
  queue or proof of scheduled publishing. Production behavior is unverified.
- **Production availability — BLOCKED:** A fresh public-site HEAD request at
  17:02 UTC returned HTTP 402 with Vercel `DEPLOYMENT_DISABLED`. GitHub pushes
  therefore do not establish deployment or production verification. Restoring
  hosting must not incur unapproved charges.
- **Creators API lookup — PREPARED / HARD DISABLED:** An admin-only server
  route and Amazon.ca single-ASIN adapter are prepared using the documented
  North American OAuth and GetItems request format. The route returns 503
  before reading settings or contacting Amazon; no environment variable can
  enable it. Mock tests check request construction, product identity and the
  disabled route. It returns only a title and validated product URL when
  eventually enabled, not images, prices or automatically approved products.
  There is no lookup interface yet. Activation requires an approved Canadian
  account and API access, server-side credentials, applicable content/link
  rights, explicit service and spending approval, and implemented rate limits
  and usage controls. Do not send credentials in chat.
- **Amazon report review — PARTIAL:** The admin content dashboard can read a
  user-selected UTF-8 Amazon report locally in the browser, with tab or comma
  delimiter, explicit column and data-row selection, exact-cent sums by
  tracking ID, and optional differences against manually supplied reference
  totals. The administrator must confirm compatible currency, period and
  commission basis; the tool does not infer a report type, exclude totals,
  deduplicate periods or verify payouts. It does not upload or persist the
  report or reference amounts. Amazon.ca documents its text download as
  [tab-separated](https://associates.amazon.ca/help/node/topic/G5KVDATAT5RKBBBG);
  actual account exports and operational reconciliation still require owner
  verification. This is not an API connection or automatic accounting ledger.
- **Curated Feed scheduling — PREPARED / OFF:** The content dashboard can
  store a daily or three-, four-, or five-weekday drafting preference in the
  proposed settings columns. Weekday slots start at 14:00 UTC. The existing
  daily behavior is unchanged unless
  `INSPIRATION_CONFIGURED_DRAFT_SCHEDULE_ENABLED=true`; enabling it also
  requires the existing drafting, environment and cron gates. No scheduler or
  flag was enabled. Without the proposed schema, settings display/write fails
  explicitly and the configured scheduling mode must remain off.
- **Images — PARTIAL:** Feed cards offer 640-by-800 and 960-by-1200 maximum
  WebP variants for browser selection; full Feed images retain their existing dimensions and private,
  no-store policy. Job-board and saved-project thumbnails are generated at
  480-by-480 maximum only after the existing private-photo authorization
  checks; the original image remains unchanged for full viewing and analysis.
  Thumbnail generation is on demand, not precomputed or cached; other upload
  paths, dedicated persistent thumbnail storage, and deployed visual/quality
  checks remain outstanding. Existing portfolio and blog cards use responsive
  Next Image sizes. Corrected SEO article validation so editorial image
  Markdown can be saved and scheduled; only public Blob URLs under the
  `seo-content` path are accepted as images. That hostname pattern does not
  establish ownership of an arbitrary Blob store; editorial review is required.
- **Static blog display — IMPLEMENTED / LOCAL TESTED:** Existing Unsplash
  article images with valid width and height parameters now provide 480px,
  960px and original-width candidates as applicable, preserving their aspect
  ratios and existing source URLs. Inline article photos load lazily; eligible
  hero photos offer responsive candidates without enabling the Next image
  optimizer. This uses the existing image host, does not alter originals, and
  does not repair broken source URLs or verify image rights. Images outside
  that exact supported host/format remain unchanged. Production visual and
  network behavior remains unverified.
- **Saved project concepts — IMPLEMENTED / LOCAL TESTED:** Saved-project
  cards now request the existing authorized 480px thumbnail for private AI
  concept images as well as original photos. If the derivative fails, cards
  retry the original; external legacy URLs remain unchanged. The original
  private image and AI-analysis data are not modified. The shared saved-project
  list and existing-photo upload previews also use private thumbnails; local
  previews stay local and full-detail views remain unchanged.
- **Amazon — PARTIAL / GATED:** The existing content dashboard now has an
  administrator-only Canada tracking-ID setting and an opt-in way to prepare
  canonical direct product links for manual review. A supplied manual tagged
  URL takes precedence. Candidates remain inactive until the existing
  destination, tag and rights checks are completed. The ID is not a credential
  and does not establish Amazon account approval, link-format eligibility or
  entitlement to use Amazon content. No account, tag or product was configured.
  The setting requires the proposed
  [schema additions](./proposals/amazon-associates-settings.sql) and the existing
  publishing settings/event tables; **no SQL was executed**. Verify migration
  history, actual definitions, a recoverable backup and explicit approval
  before any Production DDL.
- **Recommendations and content — PARTIAL / GATED:** Published blog articles
  and Feed details can display active, verified catalogue products matched by
  category; homeowners can request category-matched suggestions on saved
  projects without sending project descriptions to the API. Existing
  disclosures and click events remain. The gated curated Feed bundle worker
  now prepares a short product-considerations guide section from verified
  catalogue text; an admin must confirm submitting any linked published-article
  change for review. Existing duplication and human-approval gates remain.
  The existing content dashboard now lists recent Feed and SEO items awaiting
  review, scheduled and published. It is an overview, not a replacement for
  the two existing editorial workflows.
- **Draft repeat prevention and overview — IMPLEMENTED / GATED:** Curated
  drafting skips an existing bundle with the same current caption and guide
  section even after its 30-day product cooldown, including a match from
  another catalogue entry. Changed catalogue text may produce a new draft.
  This is exact matching against current stored bundle text, not semantic
  duplicate detection. Worker-to-worker locking is prepared as noted above;
  concurrent editorial changes are not covered. The content
  overview separately shows approved articles that need schedule review or
  whose authorization could not be loaded instead of omitting them.
  Existing drafting and publishing gates remain unchanged.
- **SEO catalogue selection — PREPARED / DRAFTING HARD OFF:** When both
  existing content-writing gates and a future approved SEO drafting flow are
  enabled, a new SEO draft can associate up to three active, verified,
  editor-approved category matches via the existing article/product relation.
  Selection respects a recognized primary category before falling back to
  the topic query/title; published blog matching likewise falls back to the
  article title when its category is broad.
  Selection is deterministic; catalogue products and URLs are not sent to the
  drafting model or embedded in article Markdown. Blog Studio displays linked
  products for review, and the published recommendation component prioritizes
  those links while rechecking catalogue status and URLs. Blog Studio can set
  draft or approved articles to automatic category matches or an exclusive
  manual selection, including no products. Saving resets article approval;
  mode changes are audited in existing SEO events and catalogue changes
  respect manual selections. Published-article selection changes are not
  supported. Selection, review/error handling, mode and deactivation behavior
  have mock-based focused tests. No real draft, provider call, publication
  or paid service was run; drafting remains hard-disabled and end-to-end and
  database transaction behavior remain unverified.
- **Catalogue buying-guide starters — PREPARED / HUMAN REVIEW REQUIRED:**
  Blog Studio can create a private, unscheduled starter for an unused approved
  topic when a matching active, verified catalogue product exists. It uses no
  AI or product images, associates current catalogue products through the
  existing relation, and does not embed product claims or affiliate URLs in
  the starter text. The existing SEO settings row serializes creation; only
  one substantially unedited starter can be pending at a time. Approval
  requires removal of its editorial note and a substantial rewrite, checked
  using an eight-word overlap heuristic; this is not a guarantee of
  originality, accuracy or product suitability. An editor must verify facts,
  products and rights. Focused mock tests passed; the database lock,
  production behavior and real account data have not been verified.
- **Amazon integration and reconciliation remain unfinished:** Obtain the
  approved Amazon.ca Associates tracking ID, site/account approval, permitted
  linking format, product-image usage rights and Canadian Creators API
  eligibility/credentials before configuring an integration. Creators API is
  for authorized product data, not evidence of access to commission reporting.
  Amazon.ca provides [Associates reports](https://associates.amazon.ca/welcome/topic/reports)
  and [tracking-ID reporting](https://associates.amazon.ca/help/node/topic/K5TZZ4AWML2QSLA);
  verify the actual authorized export format and reconciliation policy before
  relying on the local comparison. Analytics clicks are not orders, commissions or
  payouts. No live API call, persistent report import, automatic reconciliation, paid
  service, publication flag, scheduler or billing change was activated.
- **Local verification:** Focused SEO validation/image, Feed media/privacy,
  private-photo authorization/thumbnail, Amazon configuration/link,
  recommendation, curated-draft and SEO-publishing tests passed, as did
  `npm run typecheck`. No production deployment or runtime behavior is claimed.
  Continue remaining image paths, authorized Amazon/reporting and connected
  editorial scheduling. Contractor AutoPilot/private-office navigation has
  begun while external dependencies remain blocked, but the office remains
  an unfinished roadmap item.

## Development continuation — 2026-12-10

- Added an admin-only SEO editorial-image upload to the existing Blog Studio.
  The browser and server share the established photo-optimization pipeline;
  eligible JPEG, PNG and WebP files are normalized to bounded WebP display
  images before public Blob storage. The editor requires descriptive alt text
  and a public image credit and inserts the image into the existing article
  Markdown. The public renderer displays images from public Blob hosts under the
  `seo-content` path, with lazy loading and asynchronous decoding; the host
  pattern alone does not verify ownership of the Blob store.
- This closes the missing manual blog-photo upload path without a schema
  change, migration, paid generation or automatic publication. It does not
  select images automatically, license third-party images, authorize Amazon
  product-image use or retroactively optimize existing files.
- `scripts/seo-content-images.test.ts`, `npm run typecheck` and the Next.js
  production build passed locally. No environment setting or scheduler was
  enabled, and Production deployment/runtime behavior is not yet verified.
- Next: add dedicated thumbnail handling to another eligible existing display
  path, then continue rights-reviewed Feed content and approved affiliate
  imagery/reporting. Preserve original evidence and analysis photos.

## End-of-night checkpoint — 2026-12-09

- The [development handoff](./DEVELOPMENT-HANDOFF.md#end-of-night-checkpoint--2026-12-09)
  records today's completed commits, current gates, tests, production blockers,
  preserved unfinished work and the exact next development task. The current
  feature statuses and priority order below supersede historical checkpoints.
- Today's completed code through `19db1a0` is on `live`. TypeScript and the
  focused image, Feed, SEO and affiliate regression checks passed at shutdown.
  Production still returned HTTP 402 `DEPLOYMENT_DISABLED`; the quote API 500,
  draft authentication failure and complete live quote journey remain unresolved.
- **Next development task:** extend the existing photo optimization pipeline
  to additional eligible display-photo and thumbnail paths, beginning with
  the existing blog/photo upload and storage flows. Preserve original evidence
  and protected documents; do not activate services or execute migrations.
  Then continue the four current priorities below before returning to the
  deferred feature list. Broad optimization, comprehensive acceptance and final
  polishing remain deferred to the dedicated later phase.
- The pre-existing unstaged change to
  `scripts/marketplace-test-isolation.test.ts` is unrelated and unverified;
  it remains in the `live` worktree, not in GitHub. Do not overwrite or stage
  it without understanding its origin and intended use.

## Current priority — images, inspiration, SEO and affiliate content

- **Images — PARTIAL:** Profile, portfolio and Feed submissions use shared
  browser compression and server-side WebP normalization, with a 500 KiB
  target where practical. Existing lead/evidence photographs and logos retain
  their original bytes; image contents are validated before upload. A broken
  portfolio upload was repaired, and Feed, portfolio and blog cards/heroes
  have loading and failure states. Blog cards request responsive sizes. All 27
  public blog metadata image URLs returned successful HEAD responses in a
  targeted check; that does not verify every article image or loading speed.
  Sharp is a production dependency. Existing stored images are not
  retroactively converted. Blog photo uploads, other photo inputs, dedicated
  thumbnails, broader responsive-image work and a production image audit remain
  outstanding. The existing Blog Studio now supports manually adding optimized,
  credited editorial images to SEO article Markdown; automatic image selection
  and retroactive conversion remain outstanding. A local size scan found several legacy profile
  PNGs around 1.7 MiB; they were not replaced or recompressed. Private Feed images remain `private, no-store` so
  moderation and revocation are not undermined. Browser support, storage and
  actual image size/quality require deployed verification.
- **Inspiration — PARTIAL / GATED:** The existing Feed retains single-image
  posts, interactions, reporting, text screening, human image/QR/rights review,
  product links and existing activation gates. A scheduled-publication endpoint
  was selectively adapted from #31 for previously approved posts, with cron
  authentication, moderation checks, concurrency protection and audit events.
  The existing daily curated-draft worker (14:00 UTC) and hourly approved-post
  publisher are now registered in the project scheduler.
  It requires the Feed/database flags plus
  `INSPIRATION_SCHEDULED_PUBLISHING_ENABLED=true` and, in Production,
  `INSPIRATION_SCHEDULED_PUBLISHING_LIVE_APPROVED=true`; previews also require
  the existing isolated-write flags. The scheduler registration does not enable
  publishing; those flags remain disabled.
  A separate, disabled curated-draft cron can assemble a pending-review bundle
  from an approved product and published guide without invoking paid AI,
  creating an image or publishing a post. It avoids recent product reuse and
  uses a unique daily key. It requires `INSPIRATION_DRAFT_AUTOMATION_ENABLED`
  and, in Production, `INSPIRATION_DRAFT_AUTOMATION_LIVE_APPROVED`; preview
  writes retain the existing isolation flags. The registered daily invocation
  remains a no-op until these flags are approved and enabled.
  Paid image/text generation remains unimplemented; human review cannot
  guarantee detection of all concealed contact details.
- **SEO — PARTIAL / GATED:** The existing admin review page now offers an
  audited preference of three, four or five weekday slots at 14:00 UTC
  (default Monday/Wednesday/Friday). The preference is used for dates assigned
  by the existing draft generator. Administrators can explicitly authorize
  individual approved articles and configure or pause automatic publication;
  daily draft and hourly approved-publication cron entries are registered.
  Both remain no-ops until their feature gates are explicitly enabled. Drafting
  requires `SEO_DRAFT_AUTOMATION_ENABLED`, `SEO_DRAFT_BUDGET_APPROVED`,
  `SEO_PUBLISHING_SCHEMA_READY`, `SEO_DRAFT_OPENAI_API_KEY`,
  `AI_GLOBAL_DAILY_REQUEST_LIMIT`,
  `SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS`,
  `SEO_DRAFT_CONTEXT_WINDOW_TOKENS`,
  `SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION`, and
  `SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION`.
  Production additionally requires `SEO_DRAFT_AUTOMATION_LIVE_APPROVED`;
  preview requires `QUOTEXBERT_PREVIEW_ISOLATED` and
  `SEO_DRAFT_AUTOMATION_PREVIEW_ENABLED`. Scheduled publication requires
  `SEO_SCHEDULED_PUBLISHING_ENABLED` and `SEO_PUBLISHING_SCHEMA_READY`;
  Production additionally requires `SEO_SCHEDULED_PUBLISHING_LIVE_APPROVED`,
  while preview requires `QUOTEXBERT_PREVIEW_ISOLATED` and
  `SEO_SCHEDULED_PUBLISHING_PREVIEW_ENABLED`. No environment settings were
  changed in this increment; deployed values remain unverified.
  Content duplicates are checked across generated drafts, administrative
  approval/manual publication, scheduled publication and approved guide
  updates, in addition to existing topic/title/slug checks. The detail-page CTA
  now links to both the free estimate and project posting. Curated queries and
  topics remain source-managed; the current branch has no Search Console
  opportunity integration or admin topic editor. No paid generation or
  automatic publication was activated; production verification and automatic
  image selection remain outstanding.
- **SEO schema proposal:** The Prisma models `SeoPublishingSettings` and
  `SeoPublishingEvent` are present, but no repository migration creates their
  tables. [The proposed SQL](./proposals/seo-publishing-schema.sql) creates only
  those two tables and their declared indexes; it does not create articles or
  enable publication. It assumes the existing `seo_articles` migration is
  already applied. Before Production use, compare actual table definitions and
  migration history, verify a recoverable backup, and approve the exact DDL.
  Rollback requires disabling both publishing flags and the scheduler, then
  preserving any event records before dropping only those two newly created
  tables; coordinate recovery if they already existed. No Production migration
  was executed. A disposable, identity-guarded local PostgreSQL test applied
  the existing article migration and proposal, and verified concurrent runs
  and transactional rollback; Production readiness remains unverified.
- **Amazon — PARTIAL / GATED:** Feed and blog recommendations continue to use
  active, verified, approved catalogue products and Amazon's required
  disclosure, “As an Amazon Associate I earn from qualifying purchases.”
  Visualizer results can show existing catalogue recommendations matched to
  locally identified renovation categories, without sending the project
  description to the recommendations endpoint. Only active, verified products
  with approved Amazon.ca destinations and tagged links are returned. Direct Amazon links emit an
  `affiliate_outbound_click` event through existing Google Analytics when it is
  configured; counts are clicks, not sales or commissions, and can be missed.
  The existing report review reads merchant-supplied commission data locally in
  the browser and does not retain historical reports. The official Creators API
  lookup remains disabled. Recommendations require
  `INSPIRATION_FEED_ENABLED` and `INSPIRATION_DATABASE_READY`, so they cannot
  be independently enabled before that schema is approved and ready. The admin
  product form requires the **Approved
  Associates tracking URL**, including the Amazon.ca `tag`, for each product;
  the Production account/tag and permissions are unverified. Product imagery,
  buying-guide coverage and durable revenue reconciliation remain outstanding.
  No scraping, restricted image rehosting or fabricated product data was added.
- **Release:** Feature flags, billing, paid generation and Production schema
  were not changed. The user's latest direction says the public site is
  operational; this feature increment did not verify which commit is deployed.
  Deployment and live acceptance remain deferred to the separately requested
  launch-preparation phase. Production migration history, Amazon permissions,
  analytics configuration and all existing gates remain unverified.

## Feature-development priorities — 2026-12-09

This section supersedes the earlier marketplace-transition ordering. Continue
feature development in the existing website and application; defer broad
audits and comprehensive acceptance testing to the final phase. Keep essential
tests for each change. Paid services, billing activation and production
migrations still need separate owner approval. Code present on `live` is not
proof that its production deployment, flags, database or external services are
available.

| Priority | Feature | Current status and remaining work |
| --- | --- | --- |
| 1 | Unified QuoteXbert assistant | **PARTIAL:** The existing `AIAssistantPopup` and `/api/ai/assistant` support role-aware guidance, photo context, private job drafts and owned estimate, project, job, profile and quote context. The current increment adds no-model navigation for existing homeowner and contractor workflows and extends budget, quote-comparison and finance guidance. Guided AI remains gated and contractor model calls require the existing prepaid-credit approval. Cross-device history, direct photo transfer and end-to-end acceptance remain outstanding. |
| 2 | Contractor Virtual Office and AI AutoPilot | **PARTIAL / GATED:** Existing contractor customers, private projects, scheduling, finances, job board, settings and AutoPilot controls are the foundation. Complete only genuinely missing functionality within those systems; preserve manual free workflows and do not enable paid automation or external communications. |
| 3 | Affordable prepaid AI credits | **PARTIAL / DEFAULT OFF:** Separate lead and AI credit ledgers, reservations, settlement and purchase groundwork exist. Complete the approved affordable prepaid AI-credit experience without merging balances, changing unapproved prices, or enabling billing/spending flags prematurely. |
| 4 | Inspiration Feed | **PARTIAL / GATED:** Existing posts, images, comments, likes, saves, follows, moderation and product links are implemented. Daily draft and hourly approved-publishing workers are scheduled but remain behind existing feature/database flags, approved migration and storage readiness; no paid generation or automatic publishing is enabled. |
| 5 | Automatic SEO blog functionality | **PARTIAL / GATED:** Existing metadata, sitemap, local topics, editorial review and frequency controls remain. Daily draft and hourly approved-publication workers are registered with new fail-closed budget, schema and environment approval gates; duplicate article content is checked on generation and all publication/update paths. No gate configuration was changed or activated in this increment; deployed values remain unverified. Admin-editable topics and Search Console opportunity integration are not present in this branch. |
| 6 | Amazon affiliate integration | **PARTIAL / GATED:** Existing approved catalogue, blog/Feed/visualizer recommendations, outbound-click events, report-file review and Amazon-required disclosure remain. Recommendations depend on Feed/database readiness. Creators API, account permissions, product media and persistent revenue reporting require separate setup/approval; no prices, availability, ratings or commissions are fabricated. |
| 7 | AI voice receptionist | **PARTIAL / OFFLINE ONLY:** Admin-only fictional-call planning, consent validation, cost scenarios, a disconnected Twilio signature adapter and shared assistant prompt/draft/navigation reuse exist. Inbound calls, live two-way voice, persistence, support escalation, real budget enforcement and activation remain unimplemented; provider and privacy approvals remain open. |
| 8 | iOS application | **PARTIAL:** Existing Capacitor configuration and iOS shell exist. An independently verified build, device behavior, release signing and App Store readiness remain unverified. |

Further Renovation Passport development and advanced multiple-property
expansion are **DEFERRED, not cancelled**. Preserve existing code and completed
functionality without starting further expansion. Existing project,
milestone, completion and quote-comparison workflows remain in place; do not
rebuild them as part of this priority sequence.

### Requested draft PR reconciliation

- **#28:** Open draft against `main`; its head is not an ancestor of `live` and
  none of its unique commit patches matched exactly in the comparison. Current
  `live` contains evolved homepage/branding and selected security functionality,
  not the branch wholesale. Keep unlicensed reference artwork private; do not
  overwrite the current carousel or import the entire branch.
- **#30:** Open draft against `main`; its head is not an ancestor of `live` and
  no unique commit patches matched exactly. `live` has its own evolved lead/AI
  credit, subscription and gated billing architecture. The draft's separate
  trade-catalog and rewards-panel paths are not present; verified credit-reward
  flows remain incomplete despite existing referral records. Preserve existing
  subscribers and do not merge a parallel wallet or activate unapproved billing.
- **#31:** Open draft against `main`; its head is not an ancestor of `live` and
  no unique commit patches matched exactly. Feed pages, APIs, moderation, product
  links and bundle review exist in evolved form on `live`; the branch's daily
  bundle automation and three original migration files were not integrated.
  A compatible gated inspiration publishing endpoint has since been prepared.
  Review missing capabilities selectively rather than
  merging wholesale; production migration state remains unknown.

The PR comparison is against repository history and current files, not a
production deployment verification. The existing branches and drafts remain
untouched.

### Current implementation phase and next feature

- Conversation state stays in the current browser tab, is not synchronized to
  other devices and is cleared on sign-out or **Start over**. Project notes are
  user-editable and are sent with guided AI requests. Users can review proposed
  descriptions before using them; neither handoff uploads photos, generates an
  estimate, creates an image or spends credits.
- Job drafts remain private until the homeowner confirms publication. Saving
  edited draft fields is explicit. Contractor quote and profile assistance is
  advisory and does not submit or modify those records. Existing usage and
  billing flags remain unchanged.
- Attaching a saved estimate or visualizer generation uses the existing
  `SavedProject` model and owner-scoped result records. It rejects replacement
  of an existing estimate and checks for concurrent project changes; no schema
  migration is introduced.
- Failed estimator requests now show an error instead of presenting a fabricated
  fixed-price fallback. Focused tests cover these changes; a deployed end-to-end
  assistant, estimator, visualizer and project journey still requires production
  availability and appropriate AI authorization.
- This assistant increment adds local navigation to existing homeowner
  estimator, job posting, contractor discovery, quote comparison and saved
  project pages, and contractor profile, jobs, quotes, customer, appointment,
  finance, Virtual Office and AutoPilot pages. These navigation requests do not
  call the model or request credits. Model-powered guidance continues through
  the existing API and its current controls.
- **Next roadmap priority after this increment:** complete genuinely missing
  Contractor Virtual Office and AI AutoPilot functionality using existing
  components and models. This increment stops here; no work on that next
  feature is included.

## Marketplace transition checkpoint — 2026-12-09

- Pricing administration is temporarily **read-only**: authenticated admins
  can view existing rules, but POST and DELETE return 503 until a reviewed
  approval workflow and durable audit are implemented. The lock cannot be
  bypassed by setting an environment flag. This intentionally pauses existing
  administrative edits; it does not change stored prices or customer access.
  The former unaudited modification path remains historical context below.
- The dedicated local PostgreSQL cluster ran `test-credit-adjustments` and
  `test-finance` successfully with fictional records and a separately identified
  disposable database for each. Both databases were removed and the cluster
  stopped. PowerShell's `RemoteSigned` policy was set only for each child
  process; no machine, user or group policy was changed. Do not override a
  configured group policy; the runner refuses an already-running cluster.
  Production financial flags, permissions and deployment remain unverified.
- `test-pricing-audit-proposal` also exercised the exact review document SQL
  and its shape and duplicate-request constraints in a third disposable
  database. It does not implement approval or atomic pricing writes, and no
  production schema was changed.
- **Next customer-facing work, ordered while Vercel is unavailable:**
  1. Quote journey reliability: extend focused local tests of manual draft,
     submission, homeowner viewing/response, acceptance, authorization and
     status transitions; fix only reproducible issues in existing quote flows.
     The historical quote GET 500 and authentication failure still need fresh
     runtime logs and real-session verification after service returns.
  2. Messaging and job handoff: verify existing homeowner/contractor
     conversation access, message delivery/error recovery and status updates
     using mocked or guarded local fixtures, without sending customer messages.
  3. Existing homeowner job completion and contractor dashboard usability:
     address reproducible nonfinancial UX and privacy issues with focused tests,
     without changing customer records or introducing another workflow.
  4. SEO/mobile and inspiration UI regressions are lower-priority offline work.
     Public feed activation, appointments, AI spend, billing, shared-cache
     architectural changes and full browser acceptance remain blocked on their
     existing approvals, infrastructure or an available preview/Production.
  This is a priority assessment, not a claim that the live journey is fixed.

## Revenue Management Centre preparation — 2026-12-09

- **Subscriber preparation:** The Revenue Centre now has an admin-authorized,
  private/no-store, bounded, read-only view of local subscriber/category and
  legacy plan records, with exact email or ID search. An introductory-trial
  lookup is included only when its existing database-readiness flag is true;
  otherwise trial-only accounts may not be listed. Local state is not verified
  Stripe state, category rows are not unique paid subscribers, and mutation,
  trial override and promotion controls are not implemented. The plan/offer
  scratchpad is browser-only and unsaved; it publishes nothing and does not
  change the existing hard block on automated trial business verification.
- **PostgreSQL test preparation:** The existing guarded disposable-cluster
  runner now supports `test-credit-adjustments` for admin authorization, gates,
  source balances, audit metadata, retries, concurrent same/different keys,
  cross-ledger collisions and rollback. It writes fictional fixtures only after
  checking the local marker and database identity. Both this test and the
  existing finance suite passed on real disposable PostgreSQL; keep the
  adjustment flag off pending policy, production readiness and owner approval.
- **Implemented, pending deployment verification:** `/admin/revenue` is linked
  from the existing admin dashboard. It presents proposed plan/category
  mappings, links to existing pricing/refund/subscriber workflows, effective
  feature-gate states and explicitly unreconciled existing transaction records.
  The acquisition calculator uses only locally entered assumptions; it saves
  nothing and cannot authorize or initiate spending.
- **Gated implementation:** Administrators can look up a contractor and
  separately adjust existing dedicated lead or AI wallets, with an explicit
  reason, actor ID, timestamp, source and retry key in the existing ledger.
  Positive adjustments use the administrative source; negative adjustments
  require enough credits in the selected source. Purchased universal lead and
  AI allocations are displayed separately when enabled but cannot be adjusted
  here. The endpoint requires `ADMIN_CREDIT_ADJUSTMENTS_ENABLED=true`, both
  ledger database-readiness flags and the selected ledger's existing enablement
  flag. No flag was changed. Do not enable until an isolated PostgreSQL test
  verifies concurrent same-key and different-key requests, rollback, source
  balances, actor history and permission boundaries.
- **Reporting limitations:** Subscription rows are historical recorded invoice
  entries, not a collected or net revenue total. Retry duplication, currency,
  tax, refunds, disputes and mode are not reconciled. Lead-purchase rows show
  allocated credits, not monetary revenue. The page reports unavailable data
  rather than substituting zero; Stripe and the database remain unverified in
  Production. There is no attribution or verified acquisition spend tracking.
- **Financial-control review gap:** Lead-pricing POST and DELETE were
  administrator-only but lacked persistent actor/reason audit history. Both
  endpoints now fail closed for administrators as well, until a reviewed
  default-off write gate and durable audit design are implemented. Production
  configuration, activity and deployment were not verified. The existing
  founding-offer display flag defaults on unless explicitly disabled; that flag
  alone is not proof of checkout availability or payment approval. Preserve
  existing subscribers and do not assume all legacy billing controls are off.
- **Still awaiting implementation and approval:** Persistent/versioned plan
  configuration, entitlement publishing and grandfathering; multiple locations
  per trade; persistent proposed acquisition percentages and verified spend;
  reconciled subscription and credit-purchase revenue; administrator management
  of subscriber transitions, trial eligibility and promotion terms. Existing
  subscriber records, prices, trial blocks and payment settings are unchanged.
  The proposed plan allowances shown in the centre are existing code values,
  not approved pricing or an activation decision.

### Consolidated activation review

Exact review-only SQL proposals, preflight, rollback and owner decisions are maintained in [Revenue activation approval](./REVENUE-ACTIVATION-APPROVAL.md). No schema changes are approved or applied by this document.

## Pricing security and contractor revenue architecture — 2026-12-09

- Historically, pricing administration GET, POST and DELETE were secured with
  an authenticated administrator check, and SQLite-specific save SQL was
  replaced with Prisma. The later marketplace transition checkpoint supersedes
  the old write behavior: POST and DELETE now remain locked until approved
  auditing is implemented. No pricing records or configuration were changed.
- The schema has both a unique trade and a unique trade/city pair. Therefore
  more than one city rule for the same trade cannot currently be stored; the
  endpoint reports a conflict rather than overwriting another rule. Supporting
  multiple cities requires an explicitly approved schema change, migration-history
  review, tested recovery and an isolated PostgreSQL test. The existing lookup
  retains its historical fallback behavior; no fallback price is newly approved.

### Single contractor revenue architecture

- **Existing subscribers:** Keep `ContractorSubscription`, the current
  category entitlement resolver, existing Stripe customer ownership checks,
  subscription management and the signed Stripe webhook authoritative. Do not
  rewrite, cancel, migrate or reprice existing subscriptions automatically.
  Legacy tier checkout and gated proposed trial checkout still have distinct
  entry points because their trial, metadata and fulfillment semantics differ.
  Their Stripe customer retrieval/creation callbacks now share one implementation
  with credit checkout; the account-ownership verification remains shared.
  This is partial consolidation, not a completed unified checkout. A single
  plan-selection boundary and compatibility adapters must be designed and
  tested against existing subscriber and webhook behavior before replacing
  either route. Keep proposed checkout blocked until its existing flags and
  business-level trial verification permit it. The existing checkout requests
  restrict payment methods to cards; assess dynamic payment methods and complete
  delayed-payment fulfillment and risk-event handling in isolated tests before
  changing that behavior or approving activation.
- **Categories and entitlements — PARTIAL:** Normalized category matching,
  active/trialing status and access windows are implemented. The legacy tier
  and proposed group mappings remain code-defined; administrative configuration,
  versioning, grandfathering and subscriber transition rules are not complete.
- **Lead credits and refunds — PARTIAL:** Existing gated, transactional lead
  unlocks, purpose-separated balances, transaction history, evidence-based refund
  requests and administrator review restore credits to their original source.
  Credit package checkout and webhook fulfillment exist behind their existing
  gates. Confirm schema readiness, exact pricing, webhook delivery, retry and
  refund behavior before activation; no new ledger or payment integration is
  needed.
- **Administrative adjustments — GATED:** The existing ledger workflow records
  actor, reason, idempotency and source and is covered by isolated PostgreSQL
  tests. Keep it disabled until the adjustment policy, production readiness
  and activation are approved; never use customer balances as test fixtures.
- **Lead pricing — PARTIAL:** Trade/city rules and lookup exist, with the
  one-city-per-trade schema limitation above. Admin writes are currently locked;
  actual prices, fallback behavior, audited approval and rollout require
  explicit approval.
- **Revenue and acquisition budget — NOT COMPLETE:** Invoice transaction and
  affiliate attribution data and an assumptions-based economics calculator
  exist. Existing analytics are not a reconciled net subscription revenue
  ledger or an enforced acquisition budget. Specify the revenue basis, taxes,
  fees, refunds, disputes, attribution windows, approved allocation and spend
  authorization before implementing reporting and controls using existing
  records. Do not infer a percentage, initiate spending or present scenario
  inputs as actual revenue.

Before any activation: verify exact Production migration history and a tested
restore; obtain approval for each required schema change, prices and policies;
exercise checkout, signed webhooks, retries, delayed payment, refunds and
cancellation in existing isolated test infrastructure; verify tax registration
and treatment; and get separate approval for live rollout. Current Production
flag values and billing state have not been independently verified. Quote API
and authentication failures still require fresh Production logs and full
marketplace journey testing after service is restored.

## Cron security and production-readiness checkpoint — 2026-12-09

- All five existing `/api/cron` routes now use one fail-closed bearer check:
  missing, empty or whitespace-only `CRON_SECRET` returns 503; missing or
  incorrect authorization returns 401. Authorized GET/POST behavior and all
  existing schedules are retained. The unscheduled SEO-drafts route remains
  disabled. The separate contractor-announcement endpoint requires either an
  authorized admin or a configured matching cron secret.
- Verify that the correct Production `CRON_SECRET` is configured before the
  new code serves traffic, without revealing its value. Otherwise scheduled
  jobs will intentionally fail with 503. Actual Vercel cron delivery and
  Production configuration remain unverified while the site returns 402.
- Contractor follow-up reuses the shared Prisma client and fetches only the
  lead fields it uses, avoiding the previously unused homeowner relation.
  Mocked tests verify both notification types and their follow-up flags without
  changing database records. Digest per-user queries remain optimization
  candidates; preserve per-user windows and notification semantics.
- Message polling remains every three seconds for active conversations to
  retain background alerts; typing sends a request on each composer change.
  The contractor job-board notification hook polls every ten seconds and the
  header notification bell polls every thirty seconds. Any throttling or
  sharing needs explicit tests for alert delivery, auth isolation and stale
  responses; these intervals were not changed.
- SEO separation remains a design investigation, not a deployed change:
  public cost pages have static params and local content, but inherit a
  force-dynamic root containing Clerk and shared UI. A possible route-group
  split requires independently verified root layouts, identical URLs and
  metadata/JSON-LD, signed-in header hydration, protected routes, and public
  versus private cache headers. Test generated manifests and both signed-in
  and anonymous behavior in an existing preview before adopting it; do not
  share-cache personalized HTML. No SEO pages or rendering rules were changed.
- Mocked manual quote creation now verifies a missing session is rejected,
  outsiders and inactive contractors are denied, and a $0 draft is created for
  the authorized contractor. A sent quote still requires a positive amount.
  Neither the historical 401 nor quote GET 500 was reproduced against the
  real Production session/database; obtain fresh redacted logs after recovery.
- Offline-safe remaining work includes focused nonfinancial SEO/metadata
  regression checks and existing feature UI/privacy fixes with mocked data.
  Inspiration activation, appointments, billing/credit work and full browser
  acceptance remain gated by their existing approvals, infrastructure or
  Production availability.
- TypeScript and focused cron, quote, auth and polling regressions passed.
  Next: verify the scheduler secret configuration and delivery when service
  returns, then diagnose the quote errors and complete the founder-only journey.

## Cost optimization and quote investigation — 2026-12-09

- Inbox thread/quote polling, chat typing checks and mobile navigation badge
  polling pause while the tab is hidden and refresh on return. Message polling
  and the notification bell remain active in the background to preserve
  existing message and sound alerts. Auth hooks share only simultaneous role
  requests for the same Clerk user; results are not cached after completion,
  and stale hook responses are ignored after an account switch.
- Removed the scheduled SEO-draft invocation because
  `isSeoDraftAutomationEnabled()` currently always returns false. The endpoint
  and draft feature remain intact. Restore the schedule as part of any separately
  approved enablement, after the required spending cap is implemented. Other
  scheduled jobs retain their existing cadences and behavior.
- At this checkpoint, four cron routes failed open without `CRON_SECRET`; see
  the later cron security checkpoint above for the fix and remaining
  Production configuration verification.
- The renovation-cost pages use local content and `generateStaticParams`, but
  the shared root forces dynamic rendering, wraps the site in Clerk, and the
  global headers request revalidation. Removing that root setting would affect
  all routes, not only public SEO pages. Static/ISR conversion and public CDN
  caching remain deferred until a production-equivalent preview can verify
  metadata, structured data, auth hydration, private routes and cache headers.
  No private data was placed in a shared cache.
- Focused mocked quote GET tests confirm 401 for a missing Clerk session, 404
  for a missing DB user, participant scoping, and 500 for a simulated database
  error. These do not identify the historical Production failures. Fresh
  runtime logs and the full quote journey still require restored Production.
- Local TypeScript and focused polling, role, cron and quote regressions passed.
  Production CPU savings and customer-facing behavior remain unverified.

## Production CPU and marketplace QA checkpoint — 2026-12-09

- Production remained paused for exceeding the Hobby Fluid Active CPU limit;
  the public site returned HTTP 402 `DEPLOYMENT_DISABLED`. Vercel displayed a
  pause ending January 8, 2027. Fresh runtime logs and the live quote journey
  could not be checked while paused; the quote 500 and authentication failure
  remain undiagnosed.
- The displayed November 9–December 9 usage was about 336,000 function
  invocations and 3h 47m Fluid Active CPU. The available recent 12-hour
  breakdown ranked `/renovation-cost/[city]/[type]` first at 459 invocations
  and 10s CPU, followed by `/toronto/[neighbourhood]/[service]` at 27 and
  3.06s, and `/contractor-leads/[city]` at 128 and 2.11s. This short window
  does not establish the top routes or cause over the full billing period.
- The root layout forces dynamic rendering; SEO pages, middleware and Clerk
  authentication need a compatibility review before changing shared caching.
  Chat polls messages and typing, the inbox polls threads and quotes, and the
  header and mobile navigation separately poll notifications. Multiple auth
  hooks also request the user role. Scheduled jobs include per-user database
  queries, but the available metrics do not establish their full-period CPU
  contribution. The health indicator is mounted only in development.
- Mobile navigation now polls its notification and conversation badges only
  below the existing `md` breakpoint, fetching immediately when returning to
  mobile. Focused local polling and inbox regressions cover the change; the
  production effect remains unmeasured. Message notifications and private
  response caching are unchanged.

## Marketplace QA checkpoint — 2026-12-08

- The existing test job was accepted and the contractor's test message appeared
  in the conversation. Homeowner receipt, quote response and dashboard updates
  remain unverified. Isolation has code-level coverage; no authenticated
  non-test contractor live check was available.
- The approved manual test quote attempt returned "Authentication required";
  no draft was confirmed. A later same-origin profile request returned 200 and
  Clerk reported an active session, so current expiry does not explain the
  earlier failure. Its historical cause remains unverified.
- Quote polling also returned HTTP 500 separately. Runtime logs were unavailable,
  so its server-side cause is unknown. The inbox now reports quote-load failures,
  offers retry and avoids presenting a failed load as an empty quote list or
  allowing the normal Generate Quote action before a successful load.
- The job-posting page claimed all contractors were background-checked and
  rated, although job acceptance does not enforce that requirement. Its copy
  now invites homeowners to review profiles and available ratings instead;
  Production deployment `30757be` was confirmed READY.
- Real Stripe sandbox checkout and webhook delivery remain unverified; the
  earlier isolated sign-in and webhook attempts failed or timed out.

## Proposed subscription invoice safety checkpoint — 2026-12-08

- Paid proposed-plan invoices now require a matching activated trial,
  subscription, contractor, plan and Stripe customer before granting credits.
  An invoice arriving before activation fails for Stripe retry rather than
  granting prematurely. Local signed fixtures cover the retry, customer
  mismatch and duplicate grant; actual Stripe checkout and activation remain
  unverified. No pricing or billing gates were enabled.

## Monthly top-up failure ordering checkpoint — 2026-12-08

- The existing webhook ignores a late failure for the latest successfully
  recorded top-up invoice and does not send a failure notification after
  cancellation. Locally signed, isolated PostgreSQL fixtures cover these
  cases; real Stripe delivery, cross-invoice ordering and concurrent events
  remain unverified. No billing gates or pricing were enabled.

## Credit checkout delayed-payment checkpoint — 2026-12-08

- The existing one-time credit purchase webhook now waits for payment when a
  completed Checkout Session is unpaid, grants only after a paid asynchronous
  success, and records a failed asynchronous payment without granting credits.
  Session-key idempotency also covers retries and out-of-order success events.
- The isolated, locally signed webhook regression covers these outcomes and
  duplicate delivery. It is not a real Stripe sandbox test. Checkout still
  specifies card payments; no new payment method or financial gate is enabled.
  Before enabling delayed methods, configure and verify the corresponding
  Stripe webhook events and perform real sandbox acceptance.

## Contractor rollout checkpoint — 2026-12-08

- The existing category subscriptions, Job Board and private marketplace test
  workflow are deployed on `live`; the exact Production deployment for
  `5052bbd` was confirmed READY. Runtime flag and Production migration states,
  and authenticated founder access and acceptance on the website, have not
  been independently verified.
- The proposed subscription, trial, credit purchase, wallet spending and refund
  features are implemented behind their existing default-off gates. The trial
  still lacks verified business-level eligibility, and real Stripe checkout
  and authenticated webhook acceptance remain unverified. Keep the financial
  and automatic AI gates off; do not change existing prices or subscriptions.
- A small nonfinancial isolation fix keeps the designated test contractor's
  pending-acceptance limits separate for paired test jobs and real jobs. It
  uses the existing private test-account configuration and requires no schema
  or Stripe changes. Configure Production test IDs only with separate owner
  approval.
- The contractor dashboard's first-job checklist now uses the authenticated
  contractor's acceptance flag rather than another contractor's job status.
  Existing browser-local checklist marks are preserved, including any previously
  incorrect marks; this change does not alter jobs or financial data.
- Recent-job failures now show a retry or sign-in action rather than an empty
  list. Database failures propagate through the existing jobs API instead of
  being reported as successful empty results. No financial gates were changed.
- The existing subscription page contains credit balances and transaction
  history, subject to credit feature and database-readiness gates. Paid unlocks
  reject seeded test jobs; the actual Production wallet, flag settings, and
  payment and unlock flows have not been verified.
- Job acceptance, conversation, any contractor message and in-app notification now
  commit together. Retrying an existing active acceptance restores an incomplete
  conversation without another acceptance or email. The Job Board offers an
  Open Conversation action. The guarded disposable PostgreSQL test covers
  rollback, retry and concurrent slot limits; signed-in Production acceptance
  has not been independently verified.
- The optional acceptance message appears in the conversation; blank messages
  leave the conversation empty until someone writes. Acceptance no longer
  creates canned messages attributed to either participant. Recovery uses the
  saved message and retries do not duplicate it. Historical messages are
  unchanged; signed-in Production behavior remains unverified.
- Quote acceptance no longer creates canned messages attributed to the
  homeowner; the existing contractor notifications and quote status remain.
  Existing messages are unchanged. Next, run the founder-only end-to-end
  homeowner-to-contractor journey after verifying Production test isolation.
- Next: verify the exact Production migration history and recoverability, finish
  isolated Stripe acceptance, resolve trial eligibility and refund policy, and
  obtain separate approval before any financial activation.

## Stripe agent setup checkpoint — 2026-12-08

- Stripe CLI 1.56.1 is installed through WinGet. Stripe's agent setup does not support a VS Code Copilot plugin, so its official skills were installed to Copilot's personal skill directory and the documented Stripe MCP endpoint was configured with a read-only tool allowlist. This is local user configuration, not a Production feature change.
- MCP authentication and tool invocation remain unverified. Authorize only a sandbox in the Copilot OAuth flow; CLI authentication, restricted test credentials, a CLI webhook secret and two fictional Clerk test users are separate prerequisites for actual checkout acceptance. No real Stripe payment or webhook was tested.

## Stripe test-mode readiness checkpoint — 2026-12-08

- Extended the existing guarded PostgreSQL runner with a temporary loopback-only acceptance session, two fictional Clerk-test contractor fixtures, test-key preflight and a clean child-process environment. The actual webhook rejects live-mode events in this session. The runner was exercised with deliberately invalid offline fixtures; the server responded and the identified disposable database was removed. This is not a real Stripe or Clerk acceptance test.
- Stripe CLI, sandbox API key and a Clerk test instance remain unavailable locally. Secure Windows setup and the real test sequence are in `LOCAL-POSTGRES-TESTING.md`. Actual checkout, signed Stripe delivery, recurring payment, cancellation and refund acceptance remain unverified. Proposed trial checkout stays blocked and no Production flag or migration was changed.
- Purchased balances are pooled by purpose, so exact per-purchase consumption cannot currently be proven. The local testing guide describes a prospective allocation link to the existing ledger, not a new wallet; policy and migration approval are required before implementation.

## Stripe reversal review checkpoint — 2026-12-08

- Added default-off signed-event review using the existing Stripe webhook log and admin entitlements page. Full and partial refund, failed refund, charge failure, dispute and dispute reversal events record their reported amount, status, references and any candidate purchased-credit ledger entries. Review notes are audited; duplicate delivery of the same event cannot reopen a reviewed item. No customer credit is deducted and no debt or charge is created.
- The ledger pools purchased credits by purpose, not by individual purchase. Therefore exact spent-credit exposure is unknown; payment-intent matches are candidates only and missing or early events can be unmatched. Events for the same refund/dispute can overlap and must not be summed. Separately identify and replay events missed while review was disabled before any activation.
- Founder decisions needed: full and partial refund allocation/rounding across lead and AI credits (including tax); how to attribute pooled spending to purchases; treatment of spent credits without automatic debt or recharging; dispute holds, fees, wins/losses and reversals; and the administrative review/appeal and historical reconciliation policy. Do not enable deductions or billing until decisions and live-test acceptance are approved.
- Disposable PostgreSQL and locally signed simulated webhook tests cover purchase and duplicate payment, full/partial refund review, duplicate event and reviewed-event retry, a refund after simulated credit use, dispute/reinstatement, recurring top-up, cancellation event, failed payment, and two-contractor balance isolation. These do not establish actual Stripe payment, refund or cancellation behavior. Stripe test credentials, CLI and a guarded live-test runner remain unavailable.

## Stripe offline webhook checkpoint — 2026-12-08

- The existing webhook route was exercised against a new disposable PostgreSQL database using locally signed fictional events and mocked subscription retrievals, with outbound HTTP blocked. Verified invalid-signature rejection; unpaid and wrong-customer purchase rejection; one-time purchase allocation and duplicate-event idempotency; paid subscription allowance amounts and invoice retries; and monthly top-up paid-invoice retries, failed-payment status and subscription-deletion status. These are simulations, not Stripe-originated events or completed checkouts; cancellation of future Stripe billing was not exercised.
- Fixed invoice subscription lookup for both legacy `subscription` and the installed Stripe SDK's `parent.subscription_details.subscription` format. A parent-only paid invoice previously returned success without granting its allowance; the isolated regression test reproduced the failure and now passes for both formats.
- No Stripe test key, listener secret, CLI configuration or safe long-lived disposable app/test runner was available. Real checkout, Stripe delivery and retries, actual billing failure, cancellation, refund and recurring charging remain unverified. Setup prerequisites are in `LOCAL-POSTGRES-TESTING.md`. The webhook currently has no Stripe refund event reconciliation; a reviewed partial-refund and spent-credit policy is required before billing activation.
- Trial grants remain blocked; the existing Pending Verification queue is the appropriate manual review entry point, but company name and phone matches alone are not proof or grounds for automatic rejection. Production migrations, credit deductions, billing, top-ups and outgoing AutoPilot were not enabled.

## Disposable finance test checkpoint — 2026-12-08

- On a new, empty, identified local database, the existing ledger services passed: duplicate and concurrent subscription-invoice grants; trial-grant refusal; split universal purchase retry, concurrency and cross-account key rejection; one-time lead unlock, concurrent unlock, category-included bypass and same-source refund; and AI reservation, concurrent duplicate/competing reservations, actual settlement, duplicate settlement rejection, release and mixed-source settlement. Fixtures were fictional and the disposable database was dropped. These are service/database tests, not Stripe checkout, webhook, Job Board route or admin-refund end-to-end tests.
- No local Stripe test API key, webhook secret or Stripe CLI configuration was available. Real test-mode checkout, signed webhooks, invoice retries, payment failures, cancellations and monthly top-ups remain unverified. Production migration history remains unverified; no Production migration or activation was performed.
- Suggested trial review: use the existing Pending Verification queue and the already-collected company, service area, website and contact details as review leads, not proof or automatic rejection criteria. A reviewer should corroborate business identity and prior-trial history through an approved trusted source; ambiguous cases remain pending. A reviewed, stable business identity and atomic one-trial claim are still required before automated promotional grants can be enabled; the profile's verification badge alone is insufficient.

## Trial eligibility safety checkpoint — 2026-12-08

- Existing contractor profiles do not contain a verified business-unique identifier. The administrator-controlled `verified` badge identifies a profile, not a business identity or prior business trial. Company name, phone, website and account identity are not reliable substitutes.
- New proposed trial checkout now stops before Stripe, and new trial allowance grants fail closed even if their feature flags are enabled. Existing trial records, previously issued credits, legacy subscriptions and paid-invoice allowances are not modified; a duplicate activation event for an already activated trial retains its existing idempotent return. A pending pre-existing trial cannot automatically receive credits without business eligibility verification.
- This is a **no-automatic-grant safeguard**, not a completed business-level approval or deduplication system. Before enabling trials, define a trustworthy, privacy-preserving verification/review process; reconcile existing trials and unverified businesses; and enforce an atomic, business-unique claim with concurrency and retry tests. Do not treat the profile badge as that proof.
- The guarded local PostgreSQL cluster was inspected read-only and stopped afterward. Its Prisma history contains only `0_init` and `20261104130000_add_seo_article_workflow`; trial and credit tables are absent. No migration was run. Real credit-ledger integration tests require an isolated database with the reviewed financial schema already provisioned; Stripe test-mode credentials and webhook configuration are not configured in this worktree. Focused policy tests are not a substitute for those tests.
- Production migration history remains unverified. Activation requires an exact read-only migration-history comparison and verified restore, approval of the exact schema batch, isolated Stripe test-mode payment/refund/retry/cancellation checks, approved pricing and feature-flag sequence, and a tested rollback/reconciliation plan. Do not activate billing, trials, paid AI, top-ups or outgoing AutoPilot.

## Contractor continuation checkpoint — 2026-12-08

- The existing Draft Only conversation panel can refresh after a draft finishes, without reopening the conversation. It will not replace an unsent message, and conversation changes remount the panel so old drafts are not shown in another conversation. This does not enable AI processing or sending.
- Historical status, superseded by the current prepaid-credit increment above: the proposed subscription checkout and one-time universal-credit purchase APIs had no purchase controls in the subscriptions preview. A gated AI-only control now exists; do not enable it until payment acceptance, tax readiness and activation are approved and tested. Introductory-trial reservation remains unique by contractor account, not independently verified business identity; one trial per business is **not established**.
- Focused financial policy and gate tests passed, but they are not end-to-end proof of the eleven requested financial flows. Stripe test-mode configuration and isolated application-to-PostgreSQL financial tests remain unverified. Do not use real accounts or interpret mocked policy tests as payment, concurrency, refund, or cross-account isolation acceptance.
- Production migration status remains unknown: this worktree is not linked to Vercel and its process has no `DATABASE_URL`. Securely match the Production connection to the exact database without printing its value, inspect `_prisma_migrations` read-only, compare against the migration order below, verify a restorable backup, and obtain approval for the exact batch. `20261206190000_add_job_appointments` is independent of the credit chain; determine whether it belongs in the rollout rather than blindly applying all pending migrations.
- Stripe activation remains blocked on a verified test-mode account/webhook and isolated fixtures, approved trial/business eligibility and transition rules, pricing/tax/FX and AI-meter decisions, recoverability and migration approval. First exercise checkout, invoice retry, refunds, cancellation and duplicate events in test mode; then seek separate authorization for a small Production cohort. Do not set enablement or database-ready flags as part of this checkpoint.

### AI economics comparison — illustrative, not approved

The following scenarios use standard, uncached text-token rates, USD/CAD **1.4239** on December 7, 2026, and the previous 3x provider-cost scenario rounded up to whole credits. Purchased-credit value is modeled as CAD $0.01/credit; included subscription credits are **not** separately sold revenue. No charge, rate, model routing, or allowance is activated by this analysis. Reasoning tokens must be included in actual billed output; image tokens, retries, taxes, payment fees and overhead are excluded.

Sources: [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) ($1 input / $5 output per million USD), [GPT-6 Astra](https://developers.openai.com/api/docs/models/gpt-6-astra) ($10 / $50), and [Bank of Canada USD/CAD](https://www.bankofcanada.ca/valet/fx_rss/FXUSDCAD).

| Scenario | Model | Input / output tokens | Provider CAD | Scenario credits | Gross margin on purchased-credit proxy |
| --- | --- | --- | ---: | ---: | ---: |
| Routine reply | Terra | 1,000 / 250 | $0.0032 | 1 | 68.0% |
| Qualification | Terra | 2,500 / 400 | $0.0064 | 2 | 68.0% |
| Preliminary estimate | Astra | 5,000 / 900 | $0.1353 | 41 | 67.0% |
| Complex task | Astra | 20,000 / 900 | $0.3489 | 105 | 66.8% |

| Illustrative monthly usage | Replies / qualifications / estimates / complex | Provider CAD | Scenario credits |
| --- | --- | ---: | ---: |
| Low | 20 / 5 / 1 / 0 | $0.23 | 71 |
| Average | 100 / 25 / 5 / 1 | $1.51 | 460 |
| Heavy | 500 / 125 / 25 / 5 | $7.53 | 2,300 |

Recommendation: evaluate Terra for routine work and Astra for approved complex tasks, with human-reviewed quality and measured token usage before any routing or rate approval. The modeled average fits the 500-credit allowance narrowly; the heavy example requires at least 2,300 credits and does not fit every existing 500–4,500 allowance. At these hypothetical rates, consuming 500–4,500 credits would cap modeled provider cost at approximately $1.67–$15.00, but this does not establish actual subscription margin or sustainability: workload, unsuccessful calls, reasoning, exchange rates and the allocated subscription revenue remain unmeasured.

## Contractor billing and AI activation checkpoint — 2026-12-07

- Status: Code remains gated; no Production migration, Stripe billing, paid AutoPilot, or customer message was activated in this phase.
- Production migration inventory: NOT VERIFIED. `prisma migrate status` could not run because this worktree has no `DATABASE_URL`; do not call the local migration list a Production-pending list. Compare Production history against the local order below before scheduling anything.
- Local migration order to compare: `0_init` → `20261104130000_add_seo_article_workflow` → `20261206180000_add_contractor_credit_ledgers` → `20261207100000_add_credit_ledger_sources` → `20261207110000_add_universal_credit_wallet` → `20261207120000_split_universal_credit_allocations` → `20261207130000_add_lead_credit_refund_reviews` → `20261207140000_add_contractor_introductory_trials` → `20261207150000_support_universal_lead_credit_refunds` → `20261207160000_add_contractor_autopilot` → `20261207170000_add_autopilot_settings_revision` → `20261207180000_track_autopilot_usage_stats` → `20261207190000_add_ai_credit_balance_alerts` → `20261207200000_add_contractor_ai_task_approvals` → `20261207210000_add_contractor_monthly_credit_topups` → `20261207220000_add_contractor_autopilot_drafts`. `20261206190000_add_job_appointments` is separate; include it only if the appointment feature is part of the rollout. Confirm actual dependencies and migration history before applying.
- Backup/recovery: Before any Production DDL, take a provider-native recoverable backup, verify a restore to an isolated database, record the migration table/schema snapshot, and obtain explicit approval for the exact migration batch. Never reset Production or blindly apply unrelated migrations.
- Stripe inventory: Existing legacy $49/$99/$149 subscription pricing is dynamic checkout pricing; the visualizer uses its own configured price. No Production Dashboard inventory was available, so existing product/price objects are unverified. Proposed 11-plan and credit checkout code supplies inline `price_data`; those proposed objects are not verified pre-existing Stripe products. Keep all live billing disabled.
- Pricing decisions: The existing master specification remains authoritative for the 11 proposed prices, allowances, seven-day trial, lead-unlock prices, and credit packages. Still obtain approval for live billing/transition policy, AI credit conversion, FX refresh policy, taxes, and top-up amounts. AI meter values and revenue attribution remain unset.
- AI economics recommendation (modeled, not observed): For `gpt-6-astra` at $10/M uncached input, $1/M cached input, and $50/M output, and USD/CAD 1.4239, use a provisional 3× provider-cost credit charge for purchased AI credits only: `AI_PREPAID_INPUT_CREDITS_PER_MILLION=4272`, `AI_PREPAID_CACHED_INPUT_CREDITS_PER_MILLION=428`, `AI_PREPAID_OUTPUT_CREDITS_PER_MILLION=21359`. This assumes 100 purchased credits = CAD $1 and rounds each operation's charge up to whole credits; it is not approved or configured and excludes tax, payment fees, subscription allowance subsidy, and support.
  - Rate sources: [OpenAI gpt-6-astra pricing](https://developers.openai.com/api/docs/models/gpt-6-astra) and [Bank of Canada USD/CAD rate feed](https://www.bankofcanada.ca/valet/fx_rss/FXUSDCAD); FX input used here is 1.4239 CAD per USD.
  - Routine message (1,000 input / 250 output tokens): provider cost CAD $0.0320; recommend 10 credits (CAD $0.10); modeled gross margin 68.0%.
  - Qualification (2,500 / 400 tokens): CAD $0.0641; 20 credits (CAD $0.20); 68.0%.
  - Preliminary estimate (5,000 / 900 tokens): CAD $0.1353; 41 credits (CAD $0.41); 67.0%.
  - Photo analysis (8,000 input tokens including the image / 900 output): CAD $0.1780; 54 credits (CAD $0.54); 67.0%. Image token usage varies; this capability/workload is not measured in Production.
  - Complex task (20,000 / 900 tokens): CAD $0.3489; 105 credits (CAD $1.05); 66.8%. This is a scenario, not an observed task distribution.
- Required gates: Keep all enablement and `*_DATABASE_READY` flags unset until migrations, recovery, pricing, and website acceptance are approved. Relevant gates include `PROPOSED_SUBSCRIPTIONS_*`, `CONTRACTOR_TRIALS_*`, `SUBSCRIPTION_CREDIT_GRANTS_*`, `LEAD_CREDITS_*`, `LEAD_CREDIT_REFUNDS_*`, `UNIVERSAL_CREDITS_*`, `UNIVERSAL_CREDIT_PURCHASES_*`, `UNIVERSAL_LEAD_CREDIT_REFUNDS_*`, `AI_PREPAID_CREDITS_*`, `CONTRACTOR_AI_CREDIT_SPENDING_*`, `AI_CREDIT_BALANCE_ALERTS_*`, `UNIVERSAL_AI_CREDIT_FALLBACK_*`, `CONTRACTOR_AI_TASK_APPROVALS_*`, `CONTRACTOR_AUTOPILOT_*`, and `CONTRACTOR_MONTHLY_CREDIT_TOPUPS_*` (including `CONTRACTOR_MONTHLY_CREDIT_TOPUPS_TAX_READY`), plus `QUOTEXBERT_AI_ENABLED`. Draft-only data requires `CONTRACTOR_AUTOPILOT_DRAFTS_DATABASE_READY`.
- Controlled activation order: (1) verify migration history and recoverability; (2) approve exact migrations and pricing; (3) apply only that batch; (4) verify schema and set only database-ready flags; (5) exercise Stripe test-mode checkout, invoice, refund, retry, and payment-failure flows; (6) enable a small owner-approved cohort and monitor ledger balance, duplicate grants, failed payments, and support; (7) enable AutoPilot last, starting with private Draft Only and human review. Do not enable paid AutoPilot or send customer messages without explicit authorization.
- Rollback/recovery: Turn off the relevant feature gates first, stop new checkouts/top-ups, reconcile Stripe events against idempotent ledgers, preserve audit records, and restore only from the verified recovery point if forward repair is not safe. Prefer reviewed forward fixes; do not reverse/drop financial ledgers or run destructive reset commands.
- Real website acceptance: Verify owner and contractor isolation; existing subscriber entitlements; trial/renewal/cancellation disclosures; exact lead pricing and one-time unlock; dead-lead refund restoration once; prepaid reservation/settlement/release and top-up grant once under retries; failed-payment status and notices; task approval/decline and credit restoration; private draft review in the normal composer without automatic send; low-balance deduplication; and human handoff. Run on a controlled Preview/test account before any production cohort.
- Validation limitation: Focused policy/security tests, TypeScript, schema validation/generation, and isolated PostgreSQL-compatible migration/uniqueness checks pass. Full application-to-PostgreSQL integration and Production isolation/payment-failure acceptance remain blocked until an isolated database and safe test Stripe configuration are available.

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
- Remaining work: The existing lead wallet/ledger, default-off balance/history APIs, idempotent entry helpers, category-subscription bypass, exact-lead unlock checks and refund restoration/revocation are prepared. The gated Job Board unlock prices from the existing lead-pricing table, confirms the exact price, checks eligibility and acceptance limits transactionally, and spends a complete source-attributed lead-wallet balance or (when its refund workflow and schema are ready) the separate purchased universal lead allocation; ordinary subscribed-category leads remain included and are not charged twice. The lead-access resolver recognizes refunded versus active unlocks from both ledgers. Dead-lead review now accepts either ledger's exact lead-unlock transaction, and admin approval restores the same allocation once with source provenance; the universal-ledger path remains gated by its additional database-readiness and enablement flags. The subscriptions page exposes problem reporting for both sources. These refund, unlock and UI changes are local and not deployed. The unified contractor assistant, approved AutoPilot actions and receipt workflows now consume prepaid AI allowances when their feature gates are enabled. The subscriptions page combines lead, AI and (when available) universal balances while retaining separate source ledgers. The assumptions-based unit-economics calculator requires explicit inputs and contains no invented historical metrics. The display, calculator and transactional entitlement guard are in the Ready `e0ef0b8` deployment. Source attribution and refund provenance are in `449cc50` (Production Ready, independently verified by the owner). Universal-credit foundation `68baaca` and release tracking `cbdc24a` are pushed to `live`; `cbdc24a` Production Ready was confirmed. Allocation split `2b2afe6` is pushed to `live` and its Production deployment is Ready. The split adds separate lead/AI balances, purpose-isolated deductions/refunds, idempotent purpose-specific purchases, and wallet/API allocation display. Local code prepares default-off universal package checkout and paid-session fulfillment with a validated, non-duplicating lead/AI allocation; it is not deployed or active. Paid subscription grant plumbing is also local and gated. Focused Job Board, lead-claiming, category-access and billing checks, TypeScript, Prisma validation and production builds have passed for preceding increments. Migration `20261207120000_split_universal_credit_allocations` is prepared and unapplied; it aborts if the old universal wallet has any transaction or nonzero balance. A local, default-off dead-lead review flow supports text evidence and admin approval/rejection; no evidence-file upload/storage is included. Migrations `20261207130000_add_lead_credit_refund_reviews`, `20261207140000_add_contractor_introductory_trials`, and `20261207150000_support_universal_lead_credit_refunds` are prepared and unapplied. Migrations `20261207100000_add_credit_ledger_sources` and `20261207110000_add_universal_credit_wallet` are also unapplied in Production; review the full dependency chain and verify a recovery point before requesting migration approval.
- Dependencies: Final lead-credit conversion values and approved charge/refund model.
- Approval requirements: Production migrations, live credits, charge values and refund behavior require owner approval. Keep `LEAD_CREDITS_ENABLED`, `LEAD_CREDITS_DATABASE_READY`, `LEAD_CREDIT_REFUNDS_ENABLED`, `LEAD_CREDIT_REFUNDS_DATABASE_READY`, `UNIVERSAL_CREDITS_ENABLED`, `UNIVERSAL_CREDITS_DATABASE_READY`, `UNIVERSAL_CREDIT_PURCHASES_ENABLED` and `UNIVERSAL_CREDIT_PURCHASES_DATABASE_READY` unset until the relevant migrations and business rules are approved.
- Activation checklist: Review and approve the exact migrations and verify a recoverable Production backup; review the proposed development configuration and display-only trade-group mapping; set up owner-approved Stripe prices/products without changing active subscriptions; approve the billing transition and any live charge activation; confirm seven-day trial eligibility, renewal/cancellation disclosures and duplicate-trial prevention; approve dead-lead refund criteria and evidence retention; measure actual AI provider costs, lead conversion/refund rates and unit economics before enabling top-ups or spending.
- Acceptance criteria: Separate authoritative ledger; ordinary subscribed-category leads bypass credit deduction; exact-lead unlocks are transactionally idempotent; insufficient balance is rejected; refunds restore credits once and revoke that unlock. Retrying an unlocked lead after refund is supported by linking each refund to its source transaction.

### Prepaid AI credits

- Feature/task: Contractor-specific prepaid AI wallet and usage ledger.
- Existing code: `lib/ai-usage-budget.ts`, existing analytics-based usage budgets, plus the new separate AI wallet/ledger models, transaction helper and read API.
- Status: PARTIAL
- Code release: Included in the Ready `eed1cbb` Vercel Production deployment.
- Remaining work: AI wallet/ledger schema, balance/history API, token/provider/cost fields, source attribution and separate AI balance/history are prepared. AI credits remain restricted to AI usage; universal purchased credits are allocated into separate lead/AI balances. Source attribution and refund provenance in `449cc50` are Production Ready (independently verified by the owner). Monthly AI allowance grant plumbing remains default-off and invoice-idempotent; grants now accept only paid subscription creation/cycle invoices, not update/proration invoices. New grants now store the Stripe invoice or trial end date and expose the next allowance refresh from that persisted date; legacy grants without a stored period end intentionally show no date. The display remains behind the existing AI-credit gates. No proposed checkout currently emits grant metadata. The existing contractor assistant has default-off source-aware reservation/settlement, failed-operation release, request idempotency and daily/monthly caps from `ea81338`. `04ab894` adds the dashboard AutoPilot control, enablement checks, settings-revision safety and actual usage summaries. Low-credit alerts are implemented with generic in-app/email notices, explicit email consent, and per-period deduplication; migration `20261207190000_add_ai_credit_balance_alerts` is prepared and unapplied. Commit `eea1dd2` adds a server/API/UI safeguard that blocks preliminary quote drafts pending task-specific approval; its exact Production deployment was pending at the prior check (`G8RVeJitSCrnpr6yR8J9tZRjtBms`). Monthly recurring top-ups now have a gated implementation using existing Stripe checkout, universal-credit ledger, invoice-idempotent grants, explicit saved consent, cancellation, failure status, next-billing display and Stripe receipt links. The new migration `20261207210000_add_contractor_monthly_credit_topups` is prepared and unapplied; the feature is not deployed or active. Actual token and provider-cost records can inform later measurement, but production provider-cost and credit-rate configuration remain unset pending verification and approval. Reviewed revenue/margin reporting is not complete. Keep `CONTRACTOR_MONTHLY_CREDIT_TOPUPS_ENABLED`, `CONTRACTOR_MONTHLY_CREDIT_TOPUPS_DATABASE_READY`, `AI_PREPAID_CREDITS_ENABLED`, `AI_PREPAID_CREDITS_DATABASE_READY`, `CONTRACTOR_AI_CREDIT_SPENDING_ENABLED`, `CONTRACTOR_AI_CREDIT_SPENDING_DATABASE_READY`, `AI_CREDIT_BALANCE_ALERTS_ENABLED`, `AI_CREDIT_BALANCE_ALERTS_DATABASE_READY`, `UNIVERSAL_AI_CREDIT_FALLBACK_ENABLED`, `UNIVERSAL_AI_CREDIT_FALLBACK_DATABASE_READY`, `UNIVERSAL_CREDIT_PURCHASES_ENABLED` and `UNIVERSAL_CREDIT_PURCHASES_DATABASE_READY` unset until approved.
- Dependencies: Existing AI provider routing, the unapplied AI ledger migrations and approved model-cost accounting.
- Approval requirements: Production migrations, top-up prices, measured credit rates and live provider spending require owner approval. Keep monthly top-up, AI-credit spending and universal fallback flags unset until migrations, pricing configuration and activation are approved.
- Acceptance criteria: AI credits remain separate from lead credits and usage deductions are auditable.
- Monthly top-up release: `8848fac` is pushed to `live`; its exact Vercel Production deployment is pending (`6GUjdXRHqe1bQw5tWy6Jxa7AaLcj`). The feature remains disabled; migration `20261207210000_add_contractor_monthly_credit_topups` is unapplied. Keep `CONTRACTOR_MONTHLY_CREDIT_TOPUPS_ENABLED`, `CONTRACTOR_MONTHLY_CREDIT_TOPUPS_DATABASE_READY` and `CONTRACTOR_MONTHLY_CREDIT_TOPUPS_TAX_READY` unset pending owner approval, migration/recovery review and Stripe Tax readiness.
- Top-up notification increment: commit `8c40b29` adds existing Notification-model alerts for successful, failed, and canceled monthly credit top-ups. Success and failure notifications are deduplicated within the existing top-up lifecycle; notification delivery respects the contractor in-app notification preference. The feature remains default-off and no financial state or migration was changed.
- Admin AI economics report: implementation commit `ab6890e` and refunded-operation cost accounting commit `de78cd6` are pushed to `live`. The exact Vercel Production deployment containing this code is Ready at commit `0fdc318` (`8SCk9kLbMzWyviW1amorWyXofQJU`). The existing Admin Insights page shows aggregate token counts, settled/refunded/reserved credit accounting, funding-source grouping, and provider cost from configured token rates. Mixed AI/universal allocations are grouped by contractor and request to avoid double-counting operations. Missing provider-cost records on both completed and refunded operations are surfaced. Focused aggregate tests, TypeScript and Production build passed. The exact SQL ran successfully against an isolated PGlite PostgreSQL-compatible database with mixed-funding, refunded-cost, missing-cost and pending-reservation fixtures; no Production database was used. Revenue and margin are not calculated, and provider costs are not reconciled against provider invoices. Production migration, rate approval and financial activation remain out of scope.

### Contractor AI AutoPilot

- Feature/task: Default-off AI replies for authorized homeowner-to-contractor QuoteXbert conversations.
- Existing code: Unified QuoteXbert assistant, Conversation messaging, contractor profile, notification, appointment and Quote draft workflows, and prepaid AI-credit meter.
- Status: GATED; AutoPilot dashboard/settings, usage reporting, and task-specific estimate approvals are pushed to `live`; latest exact Production deployment is pending; not enabled or final-tested.
- Code release: `d1e26cd` is pushed to `live`; its exact Vercel Production deployment is Ready (`Production – quotexbert-production`, deployment `8334302687`). `265a459` is also deployed on `live` and performs final appointment eligibility/business-hour revalidation. `04ab894` and the low-credit reminder increment `c0db50b` are pushed to `live`. Safeguard commit `eea1dd2` is pushed to `live`; its exact Vercel Production deployment is pending (`G8RVeJitSCrnpr6yR8J9tZRjtBms`). Additive migrations `20261207170000_add_autopilot_settings_revision`, `20261207180000_track_autopilot_usage_stats`, and `20261207190000_add_ai_credit_balance_alerts` are prepared and unapplied. The shared AutoPilot database-ready gate must remain off until all required migrations are reviewed and applied with approval.
- Completed: Contractor-only settings API and controls; uses existing profile categories/service area; business-hour, category, conversation and reply-rate checks; default-off automatic replies; explicit permissions for qualification questions, profile answers and appointment offers; per-contractor spending caps and consent-gated purchased-credit fallback; idempotent inbound-message runs; transactional message/credit settlement; failed-operation credit release; human handoff notifications and conversation activity history. A dashboard control checks permission, eligible balance and remaining spending budget before enabling. Settings revisions prevent an in-flight reply from sending after a settings change. Existing wallet history now reports lifetime net AI spend and actual AutoPilot response, qualification and estimate counts.
- Remaining blockers: The task-specific estimate approval API and conversation controls are implemented behind `CONTRACTOR_AI_TASK_APPROVALS_ENABLED` and `CONTRACTOR_AI_TASK_APPROVALS_DATABASE_READY`; this increment is release-pending and remains disabled. Additive migration `20261207200000_add_contractor_ai_task_approvals` is prepared and unapplied. Validate the exact SQL against a recoverable non-Production database before requesting approval; never enable these flags before the migration is applied and verified. Apply other reviewed additive migrations only after explicit approval and a verified Production recovery point; configure approved database/AI-credit/AutoPilot gates and measured provider-rate configuration. Preliminary AutoPilot quote drafts remain blocked; the new manual workflow creates only private, unsent drafts after per-task approval. The upcoming allowance refresh display is code-complete for new grants with persisted period-end metadata, but remains behind existing AI-credit gates. Keep all automation and financial gates off until approved; comprehensive browser acceptance testing remains for the final phase.
- Latest approval release: `b603c75` adds the gated task-approval workflow; `fd0a92c` also enforces the existing unified-AI feature gate and tests that approval gates default off. Exact Vercel Production deployment for `fd0a92c` is pending (`8B5wCEtUUWADW5UqZZhrPZ3eJ29m`). Both approval flags remain unset; migration is unapplied.
- Safety: Uses only authorized, active, non-seeded contractor conversations. Does not connect external messaging, accept jobs, confirm appointments, send final prices, buy leads/credits, or send quotes. Appointment offers require the existing appointment feature gate and an eligible assigned active job; reply-time checks revalidate the assignment, conversation, business hours and feature availability. Any pre-existing quote drafts remain private and unsent; new quote draft generation is blocked pending task-specific approval.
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
  - Code complete: Existing feed cards use a vertically stacked, single-image layout sized for mobile and desktop. Before-and-after composite images are preserved uncropped in feed, detail and moderation views, and the submission form clarifies the single-composite-image requirement. The report flow uses an accessible inline form with server-supported reason choices and optional details. Daily curated-draft checks and hourly approved-post publishing are registered with the project scheduler; the existing flags remain off.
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
