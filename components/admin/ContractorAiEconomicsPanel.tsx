"use client";

import { useEffect, useState } from "react";

interface AiEconomicsRow {
  status: string;
  provider: string;
  model: string;
  fundingSources: string;
  operations: string;
  inputTokens: string;
  cachedInputTokens: string;
  outputTokens: string;
  creditsCharged: string;
  creditsReserved: string;
  providerCostUsdMicros: string | null;
  costRecordedOperations: string;
}

interface AiEconomicsData {
  range: string;
  since: string;
  generatedAt: string;
  totals: {
    completedOperations: string;
    refundedOperations: string;
    pendingReservations: string;
    inputTokens: string;
    cachedInputTokens: string;
    outputTokens: string;
    creditsCharged: string;
    creditsReturned: string;
    creditsReserved: string;
    providerCostUsdMicros: string;
    refundedProviderCostUsdMicros: string;
    costRecordedOperations: string;
    refundedCostRecordedOperations: string;
    operationsWithoutRecordedCost: string;
    refundedOperationsWithoutRecordedCost: string;
  };
  byModelAndFundingSource: AiEconomicsRow[];
  revenueAndMargin: { status: string; reason: string };
}

function formatInteger(value: string): string {
  try {
    return BigInt(value).toLocaleString();
  } catch {
    return "Unavailable";
  }
}

function formatUsdMicros(value: string): string {
  try {
    const micros = BigInt(value);
    const dollars = micros / BigInt(1_000_000);
    const fraction = (micros % BigInt(1_000_000)).toString().padStart(6, "0");
    return `US$${dollars.toLocaleString()}.${fraction}`;
  } catch {
    return "Unavailable";
  }
}

export default function ContractorAiEconomicsPanel() {
  const [range, setRange] = useState<"30d" | "90d">("30d");
  const [data, setData] = useState<AiEconomicsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/contractor-ai-economics?range=${range}`,
        { cache: "no-store" },
      );
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "Unable to load metered AI usage.");
        return;
      }
      setData(result as AiEconomicsData);
    } catch {
      setError("Unable to load metered AI usage.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [range]);

  return (
    <section className="mt-10 rounded-xl border bg-white p-6 shadow">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold">
            Measured contractor AI economics
          </h2>
          <p className="mt-1 text-sm text-gray-600">
            Actual token and settlement records. Provider costs are calculated
            from configured per-token rates, not reconciled provider invoices.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="text-sm text-gray-700">
            Reporting period
            <select
              value={range}
              onChange={(event) => {
                if (
                  event.target.value === "30d" ||
                  event.target.value === "90d"
                ) {
                  setRange(event.target.value);
                }
              }}
              className="ml-2 rounded border border-gray-300 px-2 py-1"
            >
              <option value="30d">30 days</option>
              <option value="90d">90 days</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="rounded border px-3 py-1.5 text-sm disabled:opacity-50"
          >
            Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <p role="status" className="mt-5 text-sm text-gray-600">
          Loading actual AI metering data…
        </p>
      ) : error ? (
        <p
          role="alert"
          className="mt-5 rounded bg-rose-50 p-3 text-sm text-rose-800"
        >
          {error}
        </p>
      ) : data ? (
        <>
          <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              [
                "Completed operations",
                formatInteger(data.totals.completedOperations),
              ],
              ["Input tokens", formatInteger(data.totals.inputTokens)],
              [
                "Cached input tokens",
                formatInteger(data.totals.cachedInputTokens),
              ],
              ["Output tokens", formatInteger(data.totals.outputTokens)],
              [
                "QuoteXbert credits charged",
                formatInteger(data.totals.creditsCharged),
              ],
              [
                "Provider cost at configured rates",
                formatUsdMicros(data.totals.providerCostUsdMicros),
              ],
              [
                "Recorded provider cost on refunded operations",
                formatUsdMicros(data.totals.refundedProviderCostUsdMicros),
              ],
              [
                "Refunded operations",
                formatInteger(data.totals.refundedOperations),
              ],
              ["Credits returned", formatInteger(data.totals.creditsReturned)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg bg-slate-50 p-4">
                <dt className="text-xs text-gray-600">{label}</dt>
                <dd className="mt-1 font-bold text-gray-900">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-gray-500">
            Period starts {new Date(data.since).toLocaleString()}. Refreshed{" "}
            {new Date(data.generatedAt).toLocaleString()}.
          </p>

          {(data.totals.pendingReservations !== "0" ||
            data.totals.operationsWithoutRecordedCost !== "0" ||
            data.totals.refundedOperationsWithoutRecordedCost !== "0") && (
            <p
              role="status"
              className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
            >
              {formatInteger(data.totals.pendingReservations)} reservations
              remain unsettled;{" "}
              {formatInteger(data.totals.operationsWithoutRecordedCost)}{" "}
              completed operations have no recorded provider cost.
              {data.totals.refundedOperationsWithoutRecordedCost !== "0" && (
                <>
                  {" "}
                  {formatInteger(
                    data.totals.refundedOperationsWithoutRecordedCost,
                  )}{" "}
                  refunded operations also have no recorded provider cost.
                </>
              )}
            </p>
          )}

          <div className="mt-5 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-gray-500">
                <tr>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Provider / model</th>
                  <th className="py-2 pr-4">Funding source</th>
                  <th className="py-2 pr-4">Operations</th>
                  <th className="py-2 pr-4">Credits charged</th>
                  <th className="py-2">Cost at configured rates (USD)</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.byModelAndFundingSource.map((row, index) => (
                  <tr
                    key={`${row.status}-${row.model}-${row.fundingSources}-${index}`}
                  >
                    <td className="py-2 pr-4 capitalize">{row.status}</td>
                    <td className="py-2 pr-4">
                      {row.provider} / {row.model}
                    </td>
                    <td className="py-2 pr-4">{row.fundingSources}</td>
                    <td className="py-2 pr-4">
                      {formatInteger(row.operations)}
                    </td>
                    <td className="py-2 pr-4">
                      {formatInteger(row.creditsCharged)}
                    </td>
                    <td className="py-2">
                      {row.providerCostUsdMicros === null
                        ? "Not recorded"
                        : formatUsdMicros(row.providerCostUsdMicros)}
                    </td>
                  </tr>
                ))}
                {data.byModelAndFundingSource.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-5 text-center text-gray-500">
                      No metered contractor AI activity was recorded in this
                      period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4">
            <h3 className="font-semibold text-amber-950">
              Revenue and margin are not calculated
            </h3>
            <p className="mt-1 text-sm text-amber-900">
              {data.revenueAndMargin.reason} Review real CAD receipts, credit
              allowances, taxes, refunds and USD/CAD conversion before setting
              any AI credit rate.
            </p>
          </div>
        </>
      ) : null}
    </section>
  );
}
