# Isolated PostgreSQL testing on Windows

The local test cluster is separate from all cloud databases. It is not a
production replica and must contain fictional data only. It is started on demand
and binds only to `127.0.0.1:55439`; no Windows service is installed.

The guarded runner expects the PostgreSQL 17 Windows binaries in
`%LOCALAPPDATA%\QuoteXbert\local-postgres\postgresql-17`. On this machine the
server, library and share files were extracted from EDB's PostgreSQL 17.12
binary archive after checking its published SHA-256 checksum. PostgreSQL's
[Windows download page](https://www.postgresql.org/download/windows/) links
to the official binary archive. No installer or administrator access is needed.

From the repository root, using Windows PowerShell:

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action init
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action start
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action migrate
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action rehearse-feed
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action test-budget
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action test-blog
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action test-feed
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action test-job-acceptance
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action test-launch-migrations
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action test-inspiration-lifecycle
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action test-finance
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action test-credit-adjustments
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action test-pricing-audit-proposal
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action test-stripe-offline
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action test-stripe-acceptance
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action rehearse-hq
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action stop
```

`init` is a one-time operation and refuses to overwrite an existing cluster.
The process-scoped PowerShell policy does not change machine or user policy.
Review `Get-ExecutionPolicy -List` and do not attempt to override a configured
group policy. Run only a trusted, reviewed local script.
The cluster uses a generated password encrypted for the current Windows user,
a restricted state directory, and SCRAM authentication. The runner constructs
its own local connection, checks the listener's process and a database identity
marker before migrations or tests, and ignores inherited `DATABASE_URL` values.
Never pass a production connection or real customer data to these tests.

`test-job-acceptance` starts only the dedicated local cluster, creates and
identifies an empty disposable database, applies only the baseline schema, and
tests fictional acceptance rollback, retries and concurrent requests. It
contacts neither Stripe nor Clerk. The identified database is removed and the
cluster is stopped unless another local client is connected.

`test-launch-migrations` uses the same guarded disposable-database procedure,
applies only the two baseline migrations, inserts fictional existing records,
and applies the two review-only launch SQL proposals atomically. It checks
record preservation, disabled-field constraints, Feed table columns, indexes,
foreign keys and representative Prisma operations. It does not modify the
preserved local database or establish production compatibility, Blob access,
release approval or migration-history registration.

`test-inspiration-lifecycle` applies only the baseline, launch Feed, gallery and
image-registry SQL to a separately identified disposable database. It checks
gallery backfill, account revocation, mocked-storage retries and a concurrent
upload-reservation lock. It does not test real Blob storage or production.

`migrate` applies only migrations currently in this checkout. `rehearse-feed`
checks the three preserved PR #31 migration blob hashes, then applies their
SQL atomically to the local database; it does not mark them applied in Prisma
migration history. `rehearse-hq` demonstrates that PR #32's original migration
fails against the mapped `leads` table and tests a corrected SQL candidate
locally. Neither rehearsal establishes production migration status or approves
a production migration. Both refuse to rerun over existing objects. Inspect
the local state and recovery plan rather than resetting a shared database.

`test-finance` requires the cluster to be stopped. It verifies the existing
cluster marker, creates a uniquely named empty database from `template0`, and
verifies a separate marker before applying only the eight baseline and
financial SQL migrations listed in the runner. It does not update Prisma
migration history or modify the preserved `qx_isolated_test` database. It runs
fictional credit-ledger fixtures with local process-only flags, then verifies
the marker again and drops only that new database. It leaves the cluster
running if another local client is connected. A failure before the new marker
is established leaves the database in place and reports its name for inspection.

The finance test exercises application ledger services, not Stripe webhooks,
checkout, authenticated routes, actual trial issuance or production data.

`test-credit-adjustments` uses the same safeguards and tests the existing admin
adjustment route against PostgreSQL with fictional identities, including
authorization, source balances, audit data, concurrent requests and rollback.
Authentication is mocked; this does not verify Clerk or production settings.
`test-pricing-audit-proposal` executes the exact review-only SQL from
[Revenue activation approval](./REVENUE-ACTIVATION-APPROVAL.md) in another
disposable database and tests its constraints. It does not activate pricing
writes or establish approval workflow, privilege restrictions or production
compatibility.

`test-stripe-offline` uses the same disposable-database safeguards and migration
sequence, plus `20261207210000_add_contractor_monthly_credit_topups`. It
invokes the actual webhook route using fictional, locally signed events and
mock subscription retrievals. HTTP and fetch calls are blocked; it does not
connect to Stripe, run checkout, prove Stripe event formats, or test real
payments. The Stripe API key in the test is a deliberately invalid fixture,
and its signing secret exists only in the test process. The database is
identified and dropped using the same guarded cleanup as `test-finance`.
The runner enables reversal-review flags only inside its test process. It
tests refund and dispute review records without deducting credits or
calculating an exact spent-credit loss. The one-time purchase fixtures also
cover delayed payment success, failure and duplicate delivery; these locally
signed events do not prove actual Stripe delivery.
Monthly top-up fixtures also check that a late failure for the latest paid
invoice does not reverse its active status or send a failure notification, and
that a failure after cancellation does not notify the contractor. This does
not verify ordering across different invoices or concurrent webhook delivery.
Proposed-plan fixtures reject a paid invoice before its trial reservation is
activated or when the Stripe customer does not match; retrying the same
locally signed invoice after activation grants the allowance once. The
activation record in this fixture is prepared directly, not through Checkout.

## Preparing real Stripe test-mode acceptance

Real Stripe acceptance remains blocked until all of these are available:

1. A dedicated Stripe **test-mode** account or sandbox, with access to
   Dashboard test data and a restricted test secret key permitting the
   customer, Checkout, subscription and invoice operations used by these
   routes, plus the charge, refund and dispute access needed for acceptance
   checks. Grant only the required test-mode permissions. Configure any
   test-mode Stripe Tax requirements for monthly top-ups.
   Never use a live key or a real customer.
2. Stripe CLI installed and authenticated to that test account, and a local
   webhook signing secret for the CLI listener forwarding to
   `http://127.0.0.1:3039/api/webhooks/stripe`. Keep secrets out of chat,
   commands' displayed output, source control and logs; enter them into
   process-scoped variables or use a secure secret manager. The CLI's `stripe listen
   --print-secret` output can be captured directly to a private variable/file
   instead of displayed. The listener also prints its signing secret at
   startup, so redirect its output to a protected location or suppress it.
3. A separate Clerk test instance and two fictional test users. The guarded
   `test-stripe-acceptance` runner creates two fictional contractor rows for
   those test-user IDs in a new, identified disposable database. It refuses
   live-format Stripe or Clerk keys and Next.js environment files, launches
   the application on loopback with a clean environment and that database
   only, and drops the identified database when the session ends. It does not
   authenticate users or verify the external Stripe/Clerk configuration.
   Never reuse the preserved local database or a Production database.
4. Local-only feature flags and `NEXT_PUBLIC_URL=http://127.0.0.1:3039`; never
   copy these settings to Production. Proposed trial checkout and automatic
   promotional grants intentionally remain blocked pending approved
   business-level eligibility. Reversal review requires both
   `STRIPE_CREDIT_REVERSAL_REVIEW_ENABLED` and
   `STRIPE_CREDIT_REVERSAL_REVIEW_DATABASE_READY`, plus
   `UNIVERSAL_CREDITS_DATABASE_READY`, in the isolated process only.
   Neither review nor marking an event reviewed deducts credits. Actual
   deductions require an approved partial-refund and spent-credit policy.

After those prerequisites, test successful and failed test-card checkouts,
paid and failed invoices, authorized recurring top-ups and cancellation,
duplicate deliveries, and full/partial refunds with separate fictional
contractors. Verify Stripe's test Dashboard, webhook deliveries and database
ledger together. These steps do not authorize any live billing, migration or
feature enablement.

For VS Code's Copilot harness, Stripe documents a manual MCP setup when its
automatic agent plugin does not support the client. The personal Copilot MCP
configuration on this machine points to `https://mcp.stripe.com` and exposes
documentation and read-only API tools only. In **Chat: Open Customizations** >
**MCP Servers**, authenticate Stripe and authorize only the intended sandbox,
with the least permissions needed. Never authorize a live environment. Start a
new Copilot session if the server or installed Stripe skills are not visible;
configuration alone does not establish authentication or tool availability.
The MCP connection is separate from the CLI and application credentials.

For the Stripe-specific setup, install the
[Stripe CLI](https://docs.stripe.com/cli) using `winget install Stripe.StripeCLI`,
then open a new PowerShell terminal. Use `stripe login` to authorize only the
intended sandbox and select it with `stripe switch`; never use `--live`. In a
private PowerShell session, enter the restricted test key without echoing it
and bind both the application and CLI to that key:

```powershell
$secureKey = Read-Host 'Stripe restricted test key' -AsSecureString
$credential = New-Object System.Management.Automation.PSCredential('test', $secureKey)
$env:STRIPE_SECRET_KEY = $credential.GetNetworkCredential().Password
if ($env:STRIPE_SECRET_KEY -notmatch '^(sk|rk)_test_') {
  Remove-Item Env:\STRIPE_SECRET_KEY -ErrorAction SilentlyContinue
  throw 'A Stripe test-mode API key is required.'
}
$env:STRIPE_API_KEY = $env:STRIPE_SECRET_KEY
$env:STRIPE_WEBHOOK_SECRET = (& stripe listen --print-secret)
if ($LASTEXITCODE -ne 0 -or $env:STRIPE_WEBHOOK_SECRET -notmatch '^whsec_') {
  throw 'Could not obtain the sandbox CLI webhook signing secret.'
}
Remove-Variable secureKey, credential
```

Do not echo these variables or share them with an assistant. In the same
private session, securely enter the Clerk test-instance secret; enter its
test publishable key and two fictional test-user IDs from the Clerk Dashboard:

```powershell
$secureClerk = Read-Host 'Clerk test-instance secret key' -AsSecureString
$credential = New-Object System.Management.Automation.PSCredential('test', $secureClerk)
$env:CLERK_SECRET_KEY = $credential.GetNetworkCredential().Password
$env:NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = Read-Host 'Clerk test publishable key'
$env:QX_STRIPE_TEST_CLERK_USER_IDS = Read-Host 'Two fictional Clerk test user IDs, comma-separated'
Remove-Variable secureClerk, credential
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action test-stripe-acceptance
```

Keep that session open. It refuses to run if another client has already
started the local cluster, port 3039 is occupied, or a Next.js environment
file could be loaded. Do not add environment files while it runs. The runner
checks the listener belongs to its own process tree and waits for an HTTP
response before reporting readiness. It permits only test-format API keys,
passes only explicitly selected variables to the application, and rejects
signed live-mode webhook events. Trial, lead-credit spending, AI spending
and AutoPilot remain off; credit-purchase, top-up and reversal-review flags
are enabled only in that isolated child process. The runner does not start
Stripe CLI or make a Stripe payment.

After the runner reports readiness, open a **second** private PowerShell
session, enter the same Stripe test key without echoing it, and start the
listener. The key must belong to the same sandbox used for `--print-secret`:

```powershell
$secureKey = Read-Host 'Stripe restricted test key' -AsSecureString
$credential = New-Object System.Management.Automation.PSCredential('test', $secureKey)
$env:STRIPE_API_KEY = $credential.GetNetworkCredential().Password
if ($env:STRIPE_API_KEY -notmatch '^(sk|rk)_test_') {
  Remove-Item Env:\STRIPE_API_KEY -ErrorAction SilentlyContinue
  throw 'A Stripe test-mode API key is required.'
}
Remove-Variable secureKey, credential
stripe listen --all-snapshot --events-from '@self' --forward-to http://127.0.0.1:3039/api/webhooks/stripe *> $null
```

The listener output is suppressed because it includes the signing secret.
Sign in at `http://127.0.0.1:3039/sign-in` with one of the two Clerk **test**
users. The existing purchase controls are intentionally not exposed yet;
from that authenticated browser session, a tester can call the existing
checkout route from the browser console:

```javascript
const response = await fetch("/api/contractor/universal-credit-purchases/checkout", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ priceCad: 25, leadCredits: 2000, aiCredits: 500 }),
});
const result = await response.json();
if (!response.ok || !result.checkoutUrl) throw new Error(result.error || "Checkout failed");
window.location.assign(result.checkoutUrl);
```

Use a Stripe test card. Verify the resulting test payment,
webhook delivery and `/api/contractor/universal-credits` balance; repeat
using the other test user to check isolation. The existing monthly top-up
route can be tested separately with explicit consent and sandbox Stripe Tax
configuration. Proposed subscription checkout and promotional trial grants
remain intentionally blocked; do not bypass their eligibility safeguard.

Stop the CLI listener first, then press Enter in the runner to stop the
application and remove the identified database. Remove process-scoped keys
from both terminals or close them. If a crash prevents cleanup, inspect the
reported local database and process identity before any manual action; do
not reset the preserved cluster. Real test-mode checkout and delivery remain
unverified until the sandbox credentials and test users are connected.

The review path stores selected event details in the existing Stripe webhook
log. The admin entitlements page lists pending review events and records the
reviewer and note when one is marked reviewed. Same-event redelivery does not
reopen it. Different events concerning the same refund or dispute remain
separate: their amounts can overlap or be cumulative and must not be summed.
Purchase matches use a payment-intent ID captured on new purchase ledger
entries when supplied by Stripe; missing IDs, earlier purchases, multiple
invoice payments, or events arriving before their purchase may remain
unmatched. Candidate matches and exact spent-credit exposure require manual
verification. Disabled review events require a separately planned replay;
turning the flag on does not backfill them.

For purchase-level attribution, the smallest prospective extension is an
allocation record linking each existing purchase credit entry to each
existing debit or reservation by purpose and amount. Update those links
atomically with the authoritative ledger, including settlement, release and
refund restoration. Historical pooled spending cannot be reconstructed
confidently without additional evidence and must remain unresolved. This
would require an approved allocation policy, migration and backfill plan; it
is not another wallet and is not implemented or activated here.

The Feed test substitutes fictional identities and a mocked image storage
adapter; it does not verify actual object storage or browser rendering. The
budget and Blog tests use real PostgreSQL transactions and no AI provider. They
remove only their own explicitly identified fictional records. Stop the cluster
after testing, including after a failure.
