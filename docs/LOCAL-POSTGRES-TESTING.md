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

The Feed test substitutes fictional identities and a mocked image storage
adapter; it does not verify actual object storage or browser rendering. The
budget and Blog tests use real PostgreSQL transactions and no AI provider. They
remove only their own explicitly identified fictional records. Stop the cluster
after testing, including after a failure.
