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

SEO drafting also requires `SEO_DRAFT_BUDGET_APPROVED=true` and a separate
`SEO_DRAFT_OPENAI_API_KEY`; it will not fall back to `OPENAI_API_KEY` or accept
the same key. Drafting is currently hard-disabled even if the flags and key are
set: the required application-side monetary cap has not been implemented.
Before removing that block, implement and test a fail-closed monthly spending
control, including concurrent reservations and uncertain provider outcomes.
Verify the approved model, its prices and supported response format, and
configure a provider-enforced monthly hard limit on the dedicated key as an
additional safeguard. Provider enforcement can lag, so actual spend may
slightly exceed the configured limit. The approval flag is an operator
attestation, not verification of either limit. Scheduled public article
publishing is not enabled by this cron.
