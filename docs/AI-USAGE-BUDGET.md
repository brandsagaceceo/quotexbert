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

SEO drafting also requires `SEO_DRAFT_BUDGET_APPROVED=true`,
`SEO_DRAFT_PROVIDER_LIMIT_VERIFIED=true`, and a separate
`SEO_DRAFT_OPENAI_API_KEY`; it will not fall back to `OPENAI_API_KEY` or accept
the same key. The cron remains fail-closed unless the feature flag, both
spending approvals, the dedicated key, valid monthly cap and pricing values,
and the global daily request limit are all configured.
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

The approved SEO model is `gpt-5.4-mini`. Its current standard API rates are
USD $0.75 input and $4.50 output per million tokens. The activation gate
requires at least 272,000 input tokens, $0.825 input and $4.95 output per
million tokens, providing a 10% rate allowance. Reconfirm current pricing
before activation; see the [official model documentation](https://developers.openai.com/api/docs/models/gpt-5.4-mini).

Before enabling drafting, verify the approved model, its prices, context limit
and supported response format, validate the ledger against a real isolated
PostgreSQL database including concurrent requests and failures, and obtain
explicit spending approval. Set `SEO_DRAFT_PROVIDER_LIMIT_VERIFIED=true` only
after confirming a provider-enforced monthly hard limit on the dedicated key.
Provider enforcement can lag, so actual spend may slightly exceed the
configured limit. The verification flag is an operator attestation, not proof
of provider billing behavior. The isolated PostgreSQL test checks concurrent
reservations, exhaustion, unresolved holds, reconciliation and month-boundary
accounting; it does not verify actual provider billing or all failure modes.
Scheduled public article publishing is not enabled by this cron.
