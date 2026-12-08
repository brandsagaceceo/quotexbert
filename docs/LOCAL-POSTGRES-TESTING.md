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
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action test-finance
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action test-stripe-offline
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action rehearse-hq
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\local-test-postgres.ps1 -Action stop
```

`init` is a one-time operation and refuses to overwrite an existing cluster.
The process-scoped PowerShell policy does not change the machine policy.
The cluster uses a generated password encrypted for the current Windows user,
a restricted state directory, and SCRAM authentication. The runner constructs
its own local connection, checks the listener's process and a database identity
marker before migrations or tests, and ignores inherited `DATABASE_URL` values.
Never pass a production connection or real customer data to these tests.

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
calculating an exact spent-credit loss.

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
   `http://localhost:3000/api/webhooks/stripe`. Keep secrets out of chat,
   commands' displayed output, source control and logs; place the test key and
   listener secret in an access-restricted, git-ignored local environment file
   via a private editor or secure secret manager. The CLI's `stripe listen
   --print-secret` output can be captured directly to a private variable/file
   instead of displayed. The listener also prints its signing secret at
   startup, so redirect its output to a protected location or suppress it.
3. A guarded real-Stripe test runner that keeps a newly created and identified
   disposable database alive for the local application and listener, sets
   `DATABASE_URL` to that database only, uses fictional authenticated
   contractors, and checks all connected Stripe keys are test-mode before any
   network call. The current offline runner drops its database on exit and is
   **not** that runner. Never reuse the preserved local database or a Production
   database as a substitute.
4. Local-only feature flags and `NEXT_PUBLIC_URL=http://localhost:3000`; never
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

For the Stripe-specific setup, install the
[Stripe CLI](https://docs.stripe.com/cli) and use `stripe login` to authorize
only the intended sandbox. Select that sandbox with `stripe switch`; never
use `--live`. In a private PowerShell session, enter the restricted test key
without echoing it and bind both the application and CLI to that key:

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

Do not echo these variables or share them with an assistant. Do not launch
the application against the preserved database. Once a guarded real-Stripe
runner and a fictional Clerk **test-instance** identity are available, it
must pass these process-scoped values into the isolated application; the
listener can then be started in a second private test-key-only session with
`stripe listen --all-snapshot --forward-to
http://127.0.0.1:3000/api/webhooks/stripe`, suppressing or privately
protecting its output because it displays the signing secret. Verify test
Dashboard webhook delivery and application processing before testing checkout.
Stop the listener and app, remove process-scoped secrets, and verify guarded
disposable-database cleanup afterward. The present runner does not yet
provide this long-lived application environment, so these steps alone do
not make actual acceptance testing safe or ready.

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

The Feed test substitutes fictional identities and a mocked image storage
adapter; it does not verify actual object storage or browser rendering. The
budget and Blog tests use real PostgreSQL transactions and no AI provider. They
remove only their own explicitly identified fictional records. Stop the cluster
after testing, including after a failure.
