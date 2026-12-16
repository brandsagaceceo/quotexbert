# SEO and Inspiration activation approval

## Current state

- The publisher display change was released separately in PR #38 at merge
  commit `a7c3e1874a6462d3606f727fbca8e41092feaa0a`. Both Vercel Production
  deployments (`quotexbert` and `quotexbert-production`) completed
  successfully. Admin-curated posts display as **QuoteXbert Inspiration**
  while the authenticated admin remains the audit actor; no user account was
  created or renamed. The moderation page is open with an authenticated
  administrator session.
- The public creator-name fix was merged in PR #39 as
  `d2f583f4100fc80f274185fbb7794bac1e670055`. The
  `quotexbert-production` deployment reports success, and the public Feed API
  responds, but currently returns no posts; runtime creator/profile rendering
  remains unverified. The separate `quotexbert` deployment is still pending.
- The six licensed candidates in
  [`inspiration-launch-candidates.json`](../../content/inspiration-launch-candidates.json)
  were submitted through the authenticated moderation form and are pending
  review, not published. Their post IDs are recorded in that JSON. The owner
  must visually approve each image and caption; an administrator must then
  complete the existing image-rights and anti-solicitation review before
  publishing.
- The nine concepts below are text prompts only. No images were generated,
  no provider was called, and no generation cost was incurred.
- SEO draft generation now has a fail-closed configuration gate and uses
  `gpt-5.4-mini`. The three weekly cron schedules are prepared in
  [`vercel.json`](../../vercel.json), but this branch is not deployed.
- A manual Neon production recovery snapshot was created and verified:
  `production at 2026-12-16 00:56:25 UTC`; it does not expire.
- The exact SQL below was rehearsed successfully in one transaction on the
  schema-only disposable Neon branch `seo-ddl-rehearsal-20261215`
  (`br-ancient-firefly-ah4eqhxu`). Verification found the three proposed
  tables, four declared non-primary-key indexes, and one settings row with
  `autoPublish=false`, `paused=false`, and `weeklyLimit=3`. The branch was
  created without customer rows and set to expire after one day.
- Neon’s historical preview now resolves to Dec 15, 2026 7:58 pm (EST) on the
  disposable rehearsal branch; the public schema preview at that point shows
  no tables. No restore was performed. The user authorized restoring only this
  disposable branch to that point; execution is blocked because the available
  Neon Console session is signed out. A restore replaces that branch's data and
  schema. Never restore Production.
- In the `quotexbert-production` Vercel project, the Production environment
  has `AI_GLOBAL_DAILY_REQUEST_LIMIT` and `CRON_SECRET` entries. Their values
  remain masked; the daily limit’s value could not be verified because Vercel
  required additional email verification. A search of project variables across
  environments returned no `SEO_` matches. The Shared-variable scope was not
  verified. No environment variables were changed.
- The guarded PostgreSQL budget test passed against the isolated local cluster
  using the existing script’s start, migrate, and test-budget actions. It
  covered concurrent reservations and reservation reconciliation; the
  expected unresolved-usage warning was emitted. No production database was
  touched.
- No production schema, Vercel environment variable, SEO article, price,
  subscription, or customer balance was changed. Six Feed drafts were created
  in the moderation queue; none has been approved or published.

## Feed review candidates

These six licensed-stock candidates are curated inspiration, not QuoteXbert
customer projects, contractor endorsements, or testimonials. Captions are the
proposed moderation text. All remain unpublished.

1. **Modern kitchen — A Brighter, More Modern Kitchen**

   ![Bright kitchen with white cabinetry, a large island, gray tile backsplash and dining area](https://www.quotexbert.com/homepage/finished-kitchen.webp)

   “A bright kitchen can feel both streamlined and welcoming: pair clean
   cabinetry with generous prep space, layered lighting and a few warm
   accents. Curated licensed stock inspiration; this is not a QuoteXbert
   customer project or endorsement.”

2. **Luxury bathroom — A Spa-Like Bathroom Retreat**

   ![Bright luxury bathroom with a freestanding bath, wood vanity, chandelier and glass shower](https://www.quotexbert.com/inspiration/bathroom.webp)

   “Warm neutrals, a freestanding tub, layered lighting and a glass shower
   create a calm, spa-inspired bathroom. Curated licensed stock inspiration;
   this is not a QuoteXbert customer project or endorsement.”

3. **Finished basement — A Finished Basement for Everyday Living**

   ![Finished basement lounge with sectional seating, wood-look flooring and a media wall](https://www.quotexbert.com/inspiration/basement.webp)

   “A finished lower level can become a comfortable lounge with flexible
   seating, durable flooring and room for movie nights or family gatherings.
   Curated licensed stock inspiration; this is not a QuoteXbert customer
   project or endorsement.”

4. **Backyard deck — A Backyard Deck for Relaxed Evenings**

   ![Wooden backyard deck with lounge chairs, garden and a swimming pool](https://www.quotexbert.com/inspiration/deck.webp)

   “A timber deck can connect outdoor seating with the garden and create a
   welcoming place to unwind. This licensed stock image is curated inspiration,
   not a QuoteXbert renovation or before-and-after claim.”

5. **Modern living room — A Calm, Modern Living Room**

   ![Modern open-plan living room with neutral seating, warm wood details and a staircase](https://www.quotexbert.com/homepage/finished-living-room.webp)

   “A neutral palette, comfortable seating and warm wood details make this
   open-plan living space feel bright and welcoming. Curated licensed stock
   inspiration; this is not a QuoteXbert customer project or endorsement.”

6. **Before and after — Before & After: A House Facade Restored**

   ![A wooden house facade shown in two states: weathered siding on the left and a restored exterior on the right](https://www.quotexbert.com/inspiration/before-after.webp)

   “One licensed Pexels image shows weathered wood siding beside a restored
   finish. This is an illustrative stock photo, not a QuoteXbert customer
   project or renovation result.”

   This is a single licensed comparison image, not evidence of work completed
   by QuoteXbert or a contractor.

No approved catalogue products are attached. Do not add affiliate links until
the product, destination URL, tracking link, and disclosure are confirmed in
the existing approved catalogue.

## Additional AI concepts — prompts only

Do not submit these prompts to an image provider until image-generation
spending is separately approved. Any resulting image must be labeled as an AI
design concept and must not be presented as a completed customer renovation.

1. **Kitchen:** “Create a polished editorial interior-design concept render
   of a contemporary GTA family kitchen with warm oak cabinetry, a pale stone
   island, layered ambient lighting, and a practical open-plan layout. Show no
   people, brands, logos, readable text, contractor signage, or before-and-after
   panels. Clearly represent an aspirational design concept rather than a
   photographed project.”
2. **Bathroom:** “Create an editorial design-concept render of a calm,
   contemporary bathroom with warm neutral finishes, a freestanding tub, a
   glass shower, and soft layered lighting. No people, logos, readable text,
   claims of accessibility or code compliance, or before-and-after framing.”
3. **Basement:** “Create a realistic interior design concept for a finished
   basement family lounge with flexible seating, warm wood accents, layered
   lighting, and a quiet media wall. No people, brands, readable text,
   construction claims, or depiction as a real customer project.”
4. **Deck:** “Create a design concept for a modest backyard deck with
   comfortable outdoor seating, garden planting, and a natural timber palette.
   Show a finished aspirational space without construction details, people,
   logos, text, or claims that it is an actual renovation.”
5. **Living room:** “Create a contemporary living-room concept with neutral
   upholstery, warm wood, natural light, and a comfortable conversation area.
   Editorial residential photography style; no people, logos, readable text,
   brand marks, or real-project claims.”
6. **Mudroom:** “Create a practical home-entry mudroom design concept with
   durable-looking floor finishes, simple storage, hooks, and a bench in a
   warm neutral palette. Do not imply technical performance or code compliance;
   no people, brands, logos, or readable text.”
7. **Laundry room:** “Create a clean, compact laundry-room design concept with
   closed storage, a useful folding surface, soft lighting, and a restrained
   colour palette. No people, logos, readable text, product branding, or
   unsupported performance claims.”
8. **Small kitchen:** “Create a bright small-kitchen design concept that uses
   thoughtful cabinetry, open visual space, warm wood accents, and layered
   lighting. Avoid dimensions, construction instructions, people, brands,
   logos, readable text, or claims that it depicts a real home.”
9. **Exterior:** “Create an aspirational renovation design concept for a
   modest Ontario bungalow exterior with refreshed neutral siding, a welcoming
   entry, simple planting, and a clear daytime view. No people, addresses,
   logos, readable text, contractor signs, or before-and-after claims.”

## SEO configuration proposal — not enabled

### Drafting and spend controls

The proposed monthly cap is **CAD $5**, not approved spending. The application
ledger is denominated in USD micros. Using the Bank of Canada reference rate
from the prior pricing review, USD $1 = CAD $1.4412, with a 20% adverse-FX
allowance the buffered rate is CAD $1.72944 per USD. The exact ceiling is USD
$2.891109; round the application cap down to
`SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS=2890000` (USD $2.89). At the buffered
rate this is CAD $4.9980816. Reconfirm the exchange rate before activation.

The [official `gpt-5.4-mini` model documentation](https://developers.openai.com/api/docs/models/gpt-5.4-mini)
lists $0.75/M input and $4.50/M output, a 272,000-token maximum input, and
structured-output support.
The proposed rates add a 10% regional-processing margin. Recheck these against
the actual account region and current provider pricing before enabling:

```text
SEO_DRAFT_AUTOMATION_ENABLED=true
SEO_DRAFT_BUDGET_APPROVED=true
SEO_DRAFT_OPENAI_API_KEY=<dedicated key; never reuse OPENAI_API_KEY>
SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS=2890000
SEO_DRAFT_CONTEXT_WINDOW_TOKENS=272000
SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION=825000
SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION=4950000
AI_GLOBAL_DAILY_REQUEST_LIMIT=<retain and verify the existing shared limit>
CRON_SECRET=<existing Vercel cron secret; verify it is configured>
```

Configure an OpenAI project or API-key **monthly hard spend limit** at no more
than USD $2.75 as an additional buffer, and verify its actual enforcement
setting before enabling. This is a proposed safeguard, not a verified setting
or spending approval. OpenAI notes that hard-limit enforcement is not
instantaneous and may slightly exceed the configured amount; exchange-rate and
settlement differences also mean this cannot promise an exact CAD invoice
ceiling. See [OpenAI spend limits](https://developers.openai.com/api/docs/guides/spend-limits).

The project-variable search returned no `SEO_` entries, so the dedicated key,
application budget, model parameters, and SEO drafting and publishing flags
are not configured as project variables. Do not enable the two `SEO_DRAFT_*`
approval flags until the budget and provider-enforced monthly hard limit are
explicitly approved and configured. The existing
`AI_GLOBAL_DAILY_REQUEST_LIMIT` and `CRON_SECRET` entries are present in
Production, but their values are masked; the daily-limit value requires
additional Vercel email verification and has not been read. The global daily
limit is shared with the homeowner assistant; retain it and assess its request
impact before any change. This package proposes no new daily-limit value.

The existing monthly ledger writes reservation events to `analytics`; no
additional spending-ledger table is proposed. Before migration approval,
confirm the production `analytics` table contains `id`, `eventName`,
`eventData`, and `timestamp`, plus its existing event/time index.

### Draft and publishing schedules

The branch adds these UTC schedules:

```text
/api/cron/seo-drafts       0 14 * * 1,3,5
/api/cron/seo-publishing   0 15 * * 1,3,5
```

Drafting is capped at one draft per scheduled day and creates drafts only.
Publication remains gated separately by
`SEO_SCHEDULED_PUBLISHING_ENABLED`,
`SEO_SCHEDULED_PUBLISHING_LIVE_APPROVED`, the database setting, and an
administrator's approval plus explicit per-article schedule authorization.
The database seed sets `autoPublish=false`, `paused=false`, and `weeklyLimit=3`.
Keep `autoPublish=false` and all scheduled-publishing flags disabled. Require
administrator approval for each article before publication; do not enable
automatic publication. No article should be generated before the spending
approval.

### Exact additive database change

The SQL proposal in
[`seo-publishing-schema.sql`](./seo-publishing-schema.sql) creates only the
Prisma models missing from the previously reported production schema:

- `seo_publishing_settings` (including `amazonCanadaTag` and
  `inspirationDraftDays`);
- `seo_publishing_events`; and
- `seo_content_update_proposals`.

It seeds one safe default row with publishing off and a three-per-week limit.
It does not alter `seo_articles`, Feed tables, customers, jobs, payments, or
balances. It intentionally fails if an object already exists; inspect before
execution rather than masking partial or drifted schema.

### Production preflight and recovery runbook

1. Confirm the Neon production project, root branch, database, and current
   migration history; do not use `prisma db push`.
2. The manual pre-change Neon production snapshot is verified:
   `production at 2026-12-16 00:56:25 UTC`, expiry never. Before execution,
   reconfirm the production project, root branch, database, migration history,
   and snapshot availability. The production analytics ledger columns and
   indexes were independently verified earlier; do not alter them.
3. The exact additive SQL was rehearsed on schema-only disposable branch
   `seo-ddl-rehearsal-20261215` (`br-ancient-firefly-ah4eqhxu`). Verification
   found the three proposed tables, four non-primary-key indexes, and the safe
   settings row. Neon’s historical preview resolves to Dec 15, 2026 7:58 pm
   (EST) on that branch, where the public schema preview shows no tables.
   The user authorized restoring only that disposable branch to the exact
   point. The current Neon Console session is signed out, so the restore has
   not occurred; authenticate, recheck the selected branch and timestamp, then
   execute only this disposable-branch restore. Never restore Production.
4. Only after explicit approval, apply the exact SQL in
   [`seo-publishing-schema.sql`](./seo-publishing-schema.sql) to the confirmed
   production database in one transaction. Verify all columns/indexes and the
   single safe settings row. Leave drafting and publishing flags disabled until
   each separate approval is in place.
5. If application behavior fails, immediately disable the SEO flags and roll
   back the application deployment; leave the additive tables in place unless
   they are verified empty and safe to remove. Do not use PITR as routine
   rollback.
6. If a database restore is genuinely required, use Neon Console **Postgres
   database → Backup & Restore → Restore from history**. Use **Time Travel
   Assist** to query and verify the exact timestamp/LSN first, then confirm the
   target branch and all databases before restoring. Neon PITR replaces all
   data and schema on the selected branch, temporarily interrupts connections,
   and creates a `{branch_name}_old_{head_timestamp}` backup branch. Verify
   that backup branch exists after restore. A restore can discard customer
   writes after the selected point; obtain separate incident approval before
   doing this in production.

Neon's documented restore behavior is linked at
[Instant restore](https://neon.com/docs/postgres/backup-restore/branch-restore).
The production snapshot, disposable SQL rehearsal, and guarded PostgreSQL
budget test are verified. The historical point is selected and previewed on
the disposable branch, but the restore action remains pending explicit
confirmation. No production migration has been applied.

## Release approval requested

The remaining explicit decisions are:

1. **Database:** approve applying the exact transaction in
   [`seo-publishing-schema.sql`](./seo-publishing-schema.sql) to the confirmed
   production database, after rechecking the snapshot and migration history.
   It creates only `seo_publishing_settings`,
   `seo_publishing_events`, and `seo_content_update_proposals`.
2. **Draft spending:** approve a CAD $5 monthly ceiling represented by the
   USD $2.89 application cap above, plus an OpenAI dedicated-key hard monthly
   limit no higher than USD $2.75. The required key is not configured as a
   project variable; shared-variable scope and the provider hard-limit setting
   remain unverified. The guarded database test passed, but drafting remains
   disabled pending key, cap, and spending approval.
3. **Deployment:** approve a release only after the current branch has passing
   Preview checks and a release commit is identified. No production deployment
   is requested in this package.

Automatic publication remains disabled; require administrator review before
publishing any article. Until the separate approvals and checks above are
complete, do not apply SQL, set spend-approval flags, generate images or
articles, schedule public publishing, or approve/publish the six pending Feed
drafts.
