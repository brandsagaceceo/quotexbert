import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import {
  AiEconomicsAggregateRow,
  AiPayAsYouGoScenario,
  estimateAiPayAsYouGoScenario,
  summarizeAiEconomicsRows,
} from "@/lib/contractor-ai-economics";

export const dynamic = "force-dynamic";

interface AiUsageAggregateRow extends AiEconomicsAggregateRow {
  provider: string;
  model: string;
  funding_sources: string;
}

export async function GET(request: NextRequest) {
  const admin = await resolveSeoAdmin();
  if (!admin) {
    return NextResponse.json(
      { error: "Admin access required." },
      { status: 403 },
    );
  }

  const range = request.nextUrl.searchParams.get("range") ?? "30d";
  if (range !== "30d" && range !== "90d") {
    return NextResponse.json(
      { error: "Choose a 30-day or 90-day reporting range." },
      { status: 400 },
    );
  }
  let scenarios: AiPayAsYouGoScenario[] | null = null;
  if (request.nextUrl.searchParams.has("scenario")) {
    const packageCreditValues = request.nextUrl.searchParams.getAll("packageCredits");
    const fields = ["usdToCadMicros", "targetMarginBps", "processorFeeBps", "processorFixedCents", "overheadCents"] as const;
    const values = fields.map((field) => request.nextUrl.searchParams.get(field));
    if (request.nextUrl.searchParams.get("scenario") !== "1" ||
        packageCreditValues.length < 1 ||
        packageCreditValues.length > 8 ||
        packageCreditValues.some((value) => !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) <= 0) ||
        new Set(packageCreditValues).size !== packageCreditValues.length ||
        values.some((value) => value === null || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))) {
      return NextResponse.json({ error: "Provide all scenario inputs as non-negative whole numbers." }, { status: 400 });
    }
    const [usdToCadMicros, targetMarginBps, processorFeeBps, processorFixedCents, overheadCents] = values.map(Number);
    if (usdToCadMicros === undefined || targetMarginBps === undefined ||
        processorFeeBps === undefined || processorFixedCents === undefined || overheadCents === undefined ||
        usdToCadMicros === 0 || targetMarginBps + processorFeeBps >= 10_000) {
      return NextResponse.json({ error: "Check package size, exchange rate, margin and processing fee." }, { status: 400 });
    }
    scenarios = packageCreditValues.map((value) => ({
      packageCredits: Number(value),
      usdToCadMicros,
      targetMarginBps,
      processorFeeBps,
      processorFixedCents,
      overheadCents,
    }));
  }
  const since = new Date(
    Date.now() - (range === "30d" ? 30 : 90) * 24 * 60 * 60 * 1000,
  );

  try {
    const rows = await prisma.$queryRaw<AiUsageAggregateRow[]>`
      WITH credit_rows AS (
        SELECT
          w."contractorId" AS contractor_id,
          COALESCE(t.metadata->>'requestId', t."usageId") AS request_id,
          t.provider AS provider,
          COALESCE(t.metadata->>'model', t.model) AS model,
          t.source AS funding_source,
          t.metadata->>'meteringStatus' AS metering_status,
          CASE
            WHEN t.metadata->>'actualProviderCostUsdMicros' ~ '^[0-9]+$'
              THEN (t.metadata->>'actualProviderCostUsdMicros')::numeric
            ELSE t."actualCostMicros"::numeric
          END AS provider_cost_usd_micros,
          CASE WHEN t.metadata->>'actualInputTokens' ~ '^[0-9]+$'
            THEN (t.metadata->>'actualInputTokens')::bigint END AS input_tokens,
          CASE WHEN t.metadata->>'cachedInputTokens' ~ '^[0-9]+$'
            THEN (t.metadata->>'cachedInputTokens')::bigint END AS cached_input_tokens,
          CASE WHEN t.metadata->>'actualOutputTokens' ~ '^[0-9]+$'
            THEN (t.metadata->>'actualOutputTokens')::bigint END AS output_tokens,
          CASE WHEN t.metadata->>'settledCredits' ~ '^[0-9]+$'
            THEN (t.metadata->>'settledCredits')::bigint ELSE 0 END AS settled_credits,
          CASE WHEN t.metadata->>'reservedCredits' ~ '^[0-9]+$'
            THEN (t.metadata->>'reservedCredits')::bigint ELSE 0 END AS reserved_credits
        FROM ai_credit_transactions t
        JOIN ai_credit_wallets w ON w.id = t."walletId"
        WHERE t.kind = 'usage' AND t."createdAt" >= ${since}

        UNION ALL

        SELECT
          w."contractorId" AS contractor_id,
          COALESCE(t.metadata->>'requestId', t."usageId") AS request_id,
          NULL::text AS provider,
          t.metadata->>'model' AS model,
          t.source AS funding_source,
          t.metadata->>'meteringStatus' AS metering_status,
          CASE WHEN t.metadata->>'actualProviderCostUsdMicros' ~ '^[0-9]+$'
            THEN (t.metadata->>'actualProviderCostUsdMicros')::numeric END AS provider_cost_usd_micros,
          CASE WHEN t.metadata->>'actualInputTokens' ~ '^[0-9]+$'
            THEN (t.metadata->>'actualInputTokens')::bigint END AS input_tokens,
          CASE WHEN t.metadata->>'cachedInputTokens' ~ '^[0-9]+$'
            THEN (t.metadata->>'cachedInputTokens')::bigint END AS cached_input_tokens,
          CASE WHEN t.metadata->>'actualOutputTokens' ~ '^[0-9]+$'
            THEN (t.metadata->>'actualOutputTokens')::bigint END AS output_tokens,
          CASE WHEN t.metadata->>'settledCredits' ~ '^[0-9]+$'
            THEN (t.metadata->>'settledCredits')::bigint ELSE 0 END AS settled_credits,
          CASE WHEN t.metadata->>'reservedCredits' ~ '^[0-9]+$'
            THEN (t.metadata->>'reservedCredits')::bigint ELSE 0 END AS reserved_credits
        FROM universal_credit_transactions t
        JOIN universal_credit_wallets w ON w.id = t."walletId"
        WHERE t.kind = 'ai_usage'
          AND t.purpose = 'ai'
          AND t."createdAt" >= ${since}
      ),
      operations AS (
        SELECT
          contractor_id,
          request_id,
          MAX(provider) AS provider,
          MAX(model) AS model,
          STRING_AGG(DISTINCT funding_source, ', ' ORDER BY funding_source) AS funding_sources,
          CASE
            WHEN BOOL_OR(metering_status = 'settled') THEN 'settled'
            WHEN BOOL_OR(metering_status = 'refunded') THEN 'refunded'
            ELSE 'reserved'
          END AS status,
          MAX(provider_cost_usd_micros) AS provider_cost_usd_micros,
          MAX(input_tokens) AS input_tokens,
          MAX(cached_input_tokens) AS cached_input_tokens,
          MAX(output_tokens) AS output_tokens,
          SUM(CASE WHEN metering_status = 'settled' THEN settled_credits ELSE 0 END) AS credits_charged,
          SUM(reserved_credits) AS credits_reserved
        FROM credit_rows
        WHERE request_id IS NOT NULL
        GROUP BY contractor_id, request_id
      )
      SELECT
        status,
        COALESCE(provider, 'not_recorded') AS provider,
        COALESCE(model, 'not_recorded') AS model,
        COALESCE(funding_sources, 'not_recorded') AS funding_sources,
        COUNT(*)::text AS operation_count,
        COALESCE(SUM(input_tokens), 0)::text AS input_tokens,
        COALESCE(SUM(cached_input_tokens), 0)::text AS cached_input_tokens,
        COALESCE(SUM(output_tokens), 0)::text AS output_tokens,
        COALESCE(SUM(credits_charged), 0)::text AS credits_charged,
        COALESCE(SUM(credits_reserved), 0)::text AS credits_reserved,
        SUM(provider_cost_usd_micros)::text AS provider_cost_usd_micros,
        COUNT(*) FILTER (WHERE provider_cost_usd_micros IS NOT NULL)::text AS cost_recorded_operations
      FROM operations
      GROUP BY status, provider, model, funding_sources
      ORDER BY status, provider, model, funding_sources
    `;

    const totals = summarizeAiEconomicsRows(rows);
    const payAsYouGoScenarios = scenarios
      ? scenarios.map((scenario) => {
          try {
            return {
              packageCredits: scenario.packageCredits,
              status: "illustrative",
              ...estimateAiPayAsYouGoScenario(totals, scenario),
            };
          } catch (error) {
            if (!(error instanceof Error) || error.message !== "AI_SCENARIO_INSUFFICIENT_DATA") throw error;
            return {
              packageCredits: scenario.packageCredits,
              status: "unavailable",
              reason: "A complete, cost-recorded usage sample with charged credits and no pending reservations is required.",
            };
          }
        })
      : null;
    const singleScenario =
      payAsYouGoScenarios?.length === 1 ? payAsYouGoScenarios[0] : null;
    const payAsYouGoScenario = singleScenario
      ? {
          status: singleScenario.status,
          ...("isScenario" in singleScenario
            ? {
                isScenario: singleScenario.isScenario,
                providerCostCadCents: singleScenario.providerCostCadCents,
                minimumPriceCadCents: singleScenario.minimumPriceCadCents,
              }
            : { reason: singleScenario.reason }),
        }
      : null;

    return NextResponse.json({
      range,
      since: since.toISOString(),
      generatedAt: new Date().toISOString(),
      payAsYouGoScenario,
      payAsYouGoScenarios,
      totals: {
        completedOperations: totals.completedOperations.toString(),
        refundedOperations: totals.refundedOperations.toString(),
        pendingReservations: totals.pendingReservations.toString(),
        inputTokens: totals.inputTokens.toString(),
        cachedInputTokens: totals.cachedInputTokens.toString(),
        outputTokens: totals.outputTokens.toString(),
        creditsCharged: totals.creditsCharged.toString(),
        creditsReturned: totals.creditsReturned.toString(),
        creditsReserved: totals.creditsReserved.toString(),
        providerCostUsdMicros: totals.providerCostUsdMicros.toString(),
        refundedProviderCostUsdMicros:
          totals.refundedProviderCostUsdMicros.toString(),
        costRecordedOperations: totals.costRecordedOperations.toString(),
        refundedCostRecordedOperations:
          totals.refundedCostRecordedOperations.toString(),
        operationsWithoutRecordedCost:
          totals.operationsWithoutRecordedCost.toString(),
        refundedOperationsWithoutRecordedCost:
          totals.refundedOperationsWithoutRecordedCost.toString(),
      },
      byModelAndFundingSource: rows.map((row) => ({
        status: row.status,
        provider: row.provider,
        model: row.model,
        fundingSources: row.funding_sources,
        operations: row.operation_count,
        inputTokens: row.input_tokens,
        cachedInputTokens: row.cached_input_tokens,
        outputTokens: row.output_tokens,
        creditsCharged: row.credits_charged,
        creditsReserved: row.credits_reserved,
        providerCostUsdMicros: row.provider_cost_usd_micros,
        costRecordedOperations: row.cost_recorded_operations,
      })),
      revenueAndMargin: {
        status: "not_calculated",
        reason:
          "A verified CAD credit-revenue rate and attributable paid-revenue allocation are not configured.",
      },
    });
  } catch (error) {
    console.error(
      "[Admin AI economics] Failed to aggregate metered usage:",
      error,
    );
    return NextResponse.json(
      { error: "Unable to load measured AI usage economics." },
      { status: 500 },
    );
  }
}
