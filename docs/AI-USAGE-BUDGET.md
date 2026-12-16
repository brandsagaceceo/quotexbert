# AI Usage Budget

The homeowner assistant and SEO draft generator share a database-backed daily
inference-request limit. Set `AI_GLOBAL_DAILY_REQUEST_LIMIT` to a positive
integer before enabling either paid feature. Missing or invalid configuration,
an exhausted limit, or a reservation/database error denies the inference.
Reservations use UTC-day accounting and are recorded without homeowner prompts,
photos, or other personal information.

The assistant separately limits each user to six requests per hour and limits
each response to 1,400 output tokens. SEO drafting is feature-flagged, runs at
most once per UTC day, and limits each response to 5,000 output tokens. Both
inference calls have request timeouts and sanitized error logging.

The application-side limit counts requests, not provider charges, and only
covers these two workflows. It is not a monetary ceiling and does not cover
other existing AI features. It does not replace provider-side spending limits,
alerts, model-access restrictions, or billing monitoring. Configure those
controls independently before enabling paid inference.

SEO drafting also requires `SEO_DRAFT_AUTOMATION_ENABLED=true`,
`SEO_DRAFT_BUDGET_APPROVED=true`, and a separate `SEO_DRAFT_OPENAI_API_KEY`; it
will not fall back to `OPENAI_API_KEY` or accept the same key. It remains
disabled unless the dedicated key, positive monthly cap, model pricing and
context configuration, and shared daily request limit are all present. Missing
or invalid configuration fails closed.
The draft workflow now includes a persistent, serializable monthly reservation
ledger in the existing analytics table. It retains the full worst-case request
reservation for the UTC month; unknown outcomes remain reserved in later months
until reconciled. The Studio shows confirmed estimated cost separately from
conservative reservations. Provider retries are disabled for drafting.

The ledger requires `SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS` (for example,
`10000000` means USD $10), `SEO_DRAFT_CONTEXT_WINDOW_TOKENS`,
`SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION`, and
`SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION`. These are positive integer values,
not authorization to spend. Rates must conservatively cover every possible
charge for the approved model, and the configured context must cover its
maximum possible input. Missing, invalid or exhausted configuration denies
inference; database errors and unknown provider outcomes retain reservations.
Reservations cover this dedicated drafting workflow only.

Before enabling drafting, verify the approved model, its prices,
context limit and supported response format, validate the ledger against a
real isolated PostgreSQL database including concurrent requests and failures,
and obtain explicit spending approval. An isolated PostgreSQL test now checks
concurrent reservations, exhaustion, unresolved holds, reconciliation and
month-boundary accounting; it does not verify actual provider billing or all
failure modes. Verify provider billing reconciliation. Then
configure a provider-enforced monthly hard limit on the dedicated key as an
additional safeguard. Provider enforcement can lag, so actual spend may
slightly exceed the configured limit. The approval flag is an operator
attestation, not verification of either limit. Scheduled public article
publishing is not enabled by this cron.

The guarded database-backed test was run against the prescribed isolated local
PostgreSQL cluster with `scripts/local-test-postgres.ps1 -Action start`,
`-Action migrate`, and `-Action test-budget`. It passed, including concurrency
and reservation-reconciliation checks; the expected unresolved-usage
reservation warning was emitted. No production database was touched.

The current proposal uses `gpt-5.4-mini` with a conservative 10% regional-rate
uplift: 272,000 input tokens, 825,000 USD micros per million input tokens, and
4,950,000 USD micros per million output tokens. These rates must be rechecked
against the provider's current pricing and deployment region before enabling the
feature. Scheduled publication is separately gated by its production flags,
database setting, and per-article approval and schedule authorization. The
proposed CAD $20 monthly amount uses the prior Bank of Canada reference rate
of USD $1 = CAD $1.4412 plus a 20% adverse-FX allowance, or CAD $1.72944 per
USD. The USD ceiling is $11.564437, rounded down to
`SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS=11560000` (USD $11.56; CAD $19.9923264
at the buffered rate). A provider hard limit of no more than USD $11.00 is
proposed as an additional buffer, not verified or approved. Provider-side
limits can lag and may slightly exceed their configured value.

The `quotexbert-production` Vercel project-variable search returned no `SEO_`
matches across its project environments. The dedicated key, application cap,
model configuration, and SEO feature gates are therefore not configured as
project variables. The Production entries for `AI_GLOBAL_DAILY_REQUEST_LIMIT`
and `CRON_SECRET` exist, but their values remain masked; Vercel required
additional email verification to reveal the daily limit, and that verification
was not initiated. Shared-variable scope was not verified. Do not treat this
configuration check as proof that paid drafting is ready.
