param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('init', 'start', 'migrate', 'rehearse-feed', 'rehearse-hq', 'test-budget', 'test-blog', 'test-feed', 'test-finance', 'test-stripe-offline', 'stop')]
  [string]$Action
)

$ErrorActionPreference = 'Stop'
$base = Join-Path $env:LOCALAPPDATA 'QuoteXbert\local-postgres'
$bin = Join-Path $base 'postgresql-17\bin'
$state = Join-Path $base 'cluster'
$data = Join-Path $state 'data'
$secretPath = Join-Path $state 'password.dpapi'
$markerPath = Join-Path $state 'identity.txt'
$pgCtl = Join-Path $bin 'pg_ctl.exe'
$psql = Join-Path $bin 'psql.exe'
$port = 55439
$user = 'qx_local_test'
$database = 'qx_isolated_test'
$repository = Split-Path -Parent $PSScriptRoot

function Invoke-Pg {
  param([string]$Database, [string]$Sql)
  $result = & $psql -X -w -h 127.0.0.1 -p $port -U $user -d $Database -A -t -v ON_ERROR_STOP=1 -c $Sql
  if ($LASTEXITCODE -ne 0) { throw 'Local PostgreSQL command failed.' }
  return ($result -join "`n").Trim()
}

function Assert-LocalServer {
  & $pgCtl status -D $data *> $null
  if ($LASTEXITCODE -ne 0) { throw 'The dedicated local test cluster is not running.' }
  $lines = Get-Content -LiteralPath (Join-Path $data 'postmaster.pid')
  $serverPid = 0
  if (-not [int]::TryParse($lines[0], [ref]$serverPid)) { throw 'Invalid local cluster process ID.' }
  $listeners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
  if ($listeners.Count -ne 1 -or $listeners[0].LocalAddress -ne '127.0.0.1' -or $listeners[0].OwningProcess -ne $serverPid) {
    throw 'The test port is not owned exclusively by the expected loopback-only cluster.'
  }
}

function Start-LocalServer {
  if (-not (Test-Path -LiteralPath $markerPath)) { throw 'Initialize the local test cluster first.' }
  & $pgCtl status -D $data *> $null
  if ($LASTEXITCODE -eq 0) { Assert-LocalServer; return }
  $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $port)
  try { $listener.Start() } catch { throw 'The local test port is already in use.' } finally { $listener.Stop() }
  & $pgCtl start -D $data -l (Join-Path $state 'postgres.log') -w -o "-c listen_addresses=127.0.0.1 -c port=$port -c shared_buffers=32MB -c max_connections=12"
  if ($LASTEXITCODE -ne 0) { throw 'Could not start the local test cluster.' }
  try { Assert-LocalServer } catch {
    & $pgCtl stop -D $data -m fast -w
    throw
  }
}

function Set-LocalPassword {
  if (-not (Test-Path -LiteralPath $secretPath)) { throw 'Local test credentials are missing.' }
  $secure = Get-Content -LiteralPath $secretPath | ConvertTo-SecureString
  $credential = New-Object System.Management.Automation.PSCredential($user, $secure)
  $env:PGPASSWORD = $credential.GetNetworkCredential().Password
}

function Assert-LocalDatabase {
  Assert-LocalServer
  $marker = (Get-Content -LiteralPath $markerPath -Raw).Trim()
  if ($marker -notmatch '^[0-9a-f]{32}$') { throw 'Invalid local database marker.' }
  $actual = Invoke-Pg $database 'SELECT identity FROM qx_local_guard.identity'
  if ($actual -ne $marker) { throw 'Local database identity mismatch; refusing to run migrations.' }
}

if (-not (Test-Path -LiteralPath $pgCtl) -or -not (Test-Path -LiteralPath $psql)) {
  throw 'Portable PostgreSQL 17 binaries are missing from the dedicated local test directory.'
}

try {
  if ($Action -eq 'init') {
    if (Test-Path -LiteralPath $state) { throw 'Cluster directory already exists; refusing to overwrite it.' }
    New-Item -ItemType Directory -Path $state | Out-Null
    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl = New-Object System.Security.AccessControl.DirectorySecurity
    $acl.SetOwner($identity)
    $acl.SetAccessRuleProtection($true, $false)
    $rule = New-Object System.Security.AccessControl.FileSystemAccessRule(
      $identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'
    )
    $acl.AddAccessRule($rule)
    Set-Acl -LiteralPath $state -AclObject $acl
    $password = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    ConvertTo-SecureString $password -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $secretPath
    $passwordFile = Join-Path $state 'init-password.txt'
    try {
      [System.IO.File]::WriteAllText($passwordFile, $password)
      & (Join-Path $bin 'initdb.exe') -D $data -U $user --encoding=UTF8 --auth-host=scram-sha-256 --auth-local=scram-sha-256 --pwfile=$passwordFile
      if ($LASTEXITCODE -ne 0) { throw 'Local cluster initialization failed.' }
    } finally {
      if (Test-Path -LiteralPath $passwordFile) { Remove-Item -LiteralPath $passwordFile }
      $password = $null
    }
    $marker = [guid]::NewGuid().ToString('N')
    Set-Content -LiteralPath $markerPath -Value $marker
    Set-LocalPassword
    try {
      Start-LocalServer
      Invoke-Pg 'postgres' "CREATE DATABASE $database" | Out-Null
      Invoke-Pg $database "CREATE SCHEMA qx_local_guard; CREATE TABLE qx_local_guard.identity (identity text NOT NULL); INSERT INTO qx_local_guard.identity VALUES ('$marker');" | Out-Null
      Assert-LocalDatabase
    } finally {
      & $pgCtl status -D $data *> $null
      if ($LASTEXITCODE -eq 0) {
        & $pgCtl stop -D $data -m fast -w
        if ($LASTEXITCODE -ne 0) { throw 'Could not stop the local test cluster after initialization.' }
      }
    }
    Write-Output 'Initialized isolated local test database; server is stopped.'
  } elseif ($Action -eq 'start') {
    Start-LocalServer
    Set-LocalPassword
    Assert-LocalDatabase
    Write-Output 'Isolated local test database is running on loopback.'
  } elseif ($Action -eq 'test-finance' -or $Action -eq 'test-stripe-offline') {
    & $pgCtl status -D $data *> $null
    if ($LASTEXITCODE -eq 0) { throw 'The local cluster is already running; do not interrupt another session.' }
    $financeId = [guid]::NewGuid().ToString('N')
    $financeDatabase = "qx_finance_$financeId"
    $started = $false
    $created = $false
    $identified = $false
    try {
      Start-LocalServer
      $started = $true
      Set-LocalPassword
      Assert-LocalDatabase
      $exists = Invoke-Pg 'postgres' "SELECT count(*) FROM pg_database WHERE datname = '$financeDatabase'"
      if ($exists -ne '0') { throw 'Disposable database name already exists.' }
      Invoke-Pg 'postgres' "CREATE DATABASE `"$financeDatabase`" TEMPLATE template0" | Out-Null
      $created = $true
      if ((Invoke-Pg $financeDatabase 'SELECT current_database()') -ne $financeDatabase) { throw 'Unexpected disposable database connection.' }
      $empty = Invoke-Pg $financeDatabase "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')"
      if ($empty -ne '0') { throw 'New database is not empty; refusing to migrate it.' }
      Invoke-Pg $financeDatabase "CREATE SCHEMA qx_finance_guard; CREATE TABLE qx_finance_guard.identity (identity text NOT NULL); INSERT INTO qx_finance_guard.identity VALUES ('$financeId')" | Out-Null
      $actual = Invoke-Pg $financeDatabase 'SELECT identity FROM qx_finance_guard.identity'
      if ($actual -ne $financeId) { throw 'Disposable database identity mismatch.' }
      $identified = $true
      $migrations = @(
        '0_init',
        '20261206180000_add_contractor_credit_ledgers',
        '20261207100000_add_credit_ledger_sources',
        '20261207110000_add_universal_credit_wallet',
        '20261207120000_split_universal_credit_allocations',
        '20261207130000_add_lead_credit_refund_reviews',
        '20261207140000_add_contractor_introductory_trials',
        '20261207150000_support_universal_lead_credit_refunds'
      )
      if ($Action -eq 'test-stripe-offline') {
        $migrations += '20261207210000_add_contractor_monthly_credit_topups'
      }
      foreach ($migration in $migrations) {
        $file = Join-Path $repository "prisma\migrations\$migration\migration.sql"
        & $psql -X -q -w -h 127.0.0.1 -p $port -U $user -d $financeDatabase -v ON_ERROR_STOP=1 --single-transaction -f $file
        if ($LASTEXITCODE -ne 0) { throw "Disposable database migration failed: $migration" }
      }
      $escapedPassword = [Uri]::EscapeDataString($env:PGPASSWORD)
      $env:DATABASE_URL = "postgresql://${user}:${escapedPassword}@127.0.0.1:${port}/${financeDatabase}?schema=public"
      $env:QX_FINANCE_TEST_MARKER = $financeId
      Push-Location $repository
      try {
        $testScript = if ($Action -eq 'test-finance') { 'scripts\contractor-credits-postgres.test.ts' } else { 'scripts\stripe-webhook-postgres.test.ts' }
        & npx.cmd --no-install tsx $testScript
        if ($LASTEXITCODE -ne 0) { throw "Disposable PostgreSQL test failed: $Action" }
      } finally { Pop-Location }
    } finally {
      Remove-Item Env:\DATABASE_URL -ErrorAction SilentlyContinue
      Remove-Item Env:\QX_FINANCE_TEST_MARKER -ErrorAction SilentlyContinue
      try {
        if ($identified) {
          Assert-LocalServer
          $actual = Invoke-Pg $financeDatabase 'SELECT identity FROM qx_finance_guard.identity'
          if ($financeDatabase -notmatch '^qx_finance_[0-9a-f]{32}$' -or $actual -ne $financeId) {
            throw 'Disposable database identity mismatch; refusing cleanup.'
          }
          Invoke-Pg 'postgres' "DROP DATABASE `"$financeDatabase`"" | Out-Null
          Write-Output 'Removed the identified disposable financial test database.'
          Assert-LocalDatabase
        } elseif ($created) {
          Write-Warning "Disposable database $financeDatabase was not identified; it was not removed."
        }
      } finally {
        if ($started) {
          Assert-LocalServer
          if (-not $env:PGPASSWORD) {
            Write-Warning 'Cannot check for other local clients; leaving the cluster running.'
          } else {
            $clients = Invoke-Pg 'postgres' "SELECT count(*) FROM pg_stat_activity WHERE backend_type = 'client backend' AND pid <> pg_backend_pid()"
            if ($clients -ne '0') {
              Write-Warning 'Other local clients are connected; leaving the cluster running.'
            } else {
              & $pgCtl stop -D $data -m fast -w
              if ($LASTEXITCODE -ne 0) { throw 'Could not stop the local test cluster.' }
            }
          }
        }
      }
    }
  } elseif ($Action -eq 'migrate' -or $Action -eq 'test-budget' -or $Action -eq 'test-blog' -or $Action -eq 'test-feed' -or $Action -eq 'rehearse-feed' -or $Action -eq 'rehearse-hq') {
    Set-LocalPassword
    Assert-LocalDatabase
    $env:DATABASE_URL = "postgresql://${user}:$($env:PGPASSWORD)@127.0.0.1:${port}/${database}?schema=public"
    Push-Location $repository
    try {
      if ($Action -eq 'migrate') {
        & npx.cmd --no-install prisma migrate deploy
        if ($LASTEXITCODE -ne 0) { throw 'Local-only Prisma migration failed.' }
      } elseif ($Action -eq 'test-budget' -or $Action -eq 'test-blog' -or $Action -eq 'test-feed') {
        $env:QX_LOCAL_TEST_MARKER = (Get-Content -LiteralPath $markerPath -Raw).Trim()
        $test = switch ($Action) {
          'test-budget' { 'scripts\seo-draft-budget-postgres.test.ts' }
          'test-blog' { 'scripts\seo-article-postgres.test.ts' }
          'test-feed' { 'scripts\inspiration-postgres.test.ts' }
        }
        & npx.cmd --no-install tsx $test
        if ($LASTEXITCODE -ne 0) { throw 'Local-only PostgreSQL test failed.' }
      } elseif ($Action -eq 'rehearse-feed') {
        $existing = Invoke-Pg $database "SELECT to_regclass('public.inspiration_posts') IS NOT NULL"
        if ($existing -ne 'f') { throw 'Feed tables already exist; refusing to reapply migration SQL.' }
        $rehearsal = Join-Path $state 'feed-migration-rehearsal'
        if (Test-Path -LiteralPath $rehearsal) { throw 'Rehearsal directory already exists; inspect it before retrying.' }
        New-Item -ItemType Directory -Path $rehearsal | Out-Null
        $archive = Join-Path $rehearsal 'migrations.tar'
        $paths = @(
          'prisma/migrations/20261124010000_add_seo_publishing_controls/migration.sql',
          'prisma/migrations/20261124030000_add_seo_content_update_proposals/migration.sql',
          'prisma/migrations/20261203200000_add_inspiration_feed_and_catalog/migration.sql'
        )
        $expected = @('768b7bfd7864ee3e2aeb2f88d61ae588066608d6', '408e85859a36f771b635c02faed546a9e72c437d', 'afb72c9c55c8d0a0093b76f121f2d8532ca389e1')
        & git archive --format=tar "--output=$archive" 2325576368410f017643939ff0269670a86b911f @paths
        if ($LASTEXITCODE -ne 0) { throw 'Could not extract preserved Feed migrations.' }
        & tar.exe -xf $archive -C $rehearsal
        if ($LASTEXITCODE -ne 0) { throw 'Could not unpack preserved Feed migrations.' }
        $files = @()
        for ($i = 0; $i -lt $paths.Count; $i++) {
          $file = Join-Path $rehearsal $paths[$i].Replace('/', '\')
          $hash = (& git hash-object -- $file).Trim()
          if ($LASTEXITCODE -ne 0 -or $hash -ne $expected[$i]) { throw 'Preserved Feed migration checksum mismatch.' }
          $files += $file
        }
        & $psql -X -w -h 127.0.0.1 -p $port -U $user -d $database -v ON_ERROR_STOP=1 --single-transaction -f $files[0] -f $files[1] -f $files[2]
        if ($LASTEXITCODE -ne 0) { throw 'Local Feed migration rehearsal failed and was rolled back.' }
        Write-Output 'Original Feed and SEO migration SQL applied atomically to the isolated database only; Prisma migration history was not modified.'
      } else {
        $existing = Invoke-Pg $database "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='leads' AND column_name='aiHqSubmissionId') OR to_regclass('public.""AiHqRelayNonce""') IS NOT NULL"
        if ($existing -ne 'f') { throw 'HQ objects already exist; refusing to reapply migration SQL.' }
        $revision = '9f9bf5a356a65bf780a87754ffd7b1880dc3b407'
        $path = 'prisma/migrations/20261204173000_ai_hq_consent_relay/migration.sql'
        $hash = (& git rev-parse "${revision}:$path").Trim()
        if ($LASTEXITCODE -ne 0 -or $hash -ne '3aae4236d8e0164b483cf09dc338369e8b81dc99') { throw 'Preserved HQ migration checksum mismatch.' }
        $lines = & git show "${revision}:$path"
        if ($LASTEXITCODE -ne 0) { throw 'Could not read the preserved HQ migration.' }
        $original = $lines -join "`n"
        if (([regex]::Matches($original, '"Lead"')).Count -ne 3) { throw 'Unexpected HQ migration contents.' }
        $rehearsal = Join-Path $state 'hq-migration-rehearsal'
        if (Test-Path -LiteralPath $rehearsal) { throw 'HQ rehearsal directory already exists; inspect it before retrying.' }
        New-Item -ItemType Directory -Path $rehearsal | Out-Null
        $originalFile = Join-Path $rehearsal 'original.sql'
        $candidateFile = Join-Path $rehearsal 'local-candidate.sql'
        [System.IO.File]::WriteAllText($originalFile, $original, (New-Object System.Text.UTF8Encoding($false)))
        $ErrorActionPreference = 'Continue'
        try {
          $originalResult = & $psql -X -w -h 127.0.0.1 -p $port -U $user -d $database -v ON_ERROR_STOP=1 --single-transaction -f $originalFile 2>&1
          $originalExit = $LASTEXITCODE
        } finally { $ErrorActionPreference = 'Stop' }
        if ($originalExit -eq 0 -or ($originalResult -join "`n") -notmatch 'relation "Lead" does not exist') {
          throw 'Original HQ migration did not fail as expected on the mapped table; inspect local state.'
        }
        $candidate = $original.Replace('"Lead"', '"leads"').Replace('"Lead_aiHq', '"leads_aiHq')
        [System.IO.File]::WriteAllText($candidateFile, $candidate, (New-Object System.Text.UTF8Encoding($false)))
        & $psql -X -w -h 127.0.0.1 -p $port -U $user -d $database -v ON_ERROR_STOP=1 --single-transaction -f $candidateFile
        if ($LASTEXITCODE -ne 0) { throw 'Corrected local HQ migration rehearsal failed and was rolled back.' }
        Write-Output 'Original HQ migration failed against mapped leads; a local-only corrected candidate succeeded. No shared migration was modified.'
      }
    } finally { Pop-Location }
  } else {
    Assert-LocalServer
    & $pgCtl stop -D $data -m fast -w
    if ($LASTEXITCODE -ne 0) { throw 'Could not stop the local test cluster.' }
    Write-Output 'Isolated local test database stopped.'
  }
} finally {
  Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:\DATABASE_URL -ErrorAction SilentlyContinue
  Remove-Item Env:\QX_LOCAL_TEST_MARKER -ErrorAction SilentlyContinue
  Remove-Item Env:\QX_FINANCE_TEST_MARKER -ErrorAction SilentlyContinue
}
