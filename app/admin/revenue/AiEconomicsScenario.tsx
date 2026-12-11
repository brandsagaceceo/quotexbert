"use client";

import { useState } from "react";

type Field = "packageCredits" | "usdToCad" | "margin" | "processorFee" | "fixedFee" | "overhead";
const fields: Array<{ key: Field; label: string; decimals: number }> = [
  { key: "packageCredits", label: "Credits in package", decimals: 0 },
  { key: "usdToCad", label: "CAD per USD (verified exchange assumption)", decimals: 6 },
  { key: "margin", label: "Target contribution margin (%)", decimals: 2 },
  { key: "processorFee", label: "Processing fee (%)", decimals: 2 },
  { key: "fixedFee", label: "Fixed processing fee (CAD)", decimals: 2 },
  { key: "overhead", label: "Other package costs (CAD)", decimals: 2 },
];

function scaledInteger(value: string, decimals: number): number | null {
  const pattern = decimals === 0 ? /^\d+$/ : new RegExp(`^\\d+(?:\\.\\d{1,${decimals}})?$`);
  if (!pattern.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const result = Number(whole) * 10 ** decimals + Number(fraction.padEnd(decimals, "0") || "0");
  return Number.isSafeInteger(result) ? result : null;
}

export default function AiEconomicsScenario() {
  const [values, setValues] = useState<Record<Field, string>>({
    packageCredits: "", usdToCad: "", margin: "", processorFee: "", fixedFee: "", overhead: "",
  });
  const [range, setRange] = useState("30d");
  const [result, setResult] = useState<{ providerCostCadCents: number; minimumPriceCadCents: number } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const calculate = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = fields.map(({ key, decimals }) => scaledInteger(values[key].trim(), decimals));
    if (parsed.some((value) => value === null)) {
      setResult(null);
      setError("Enter all scenario assumptions as non-negative numbers using the indicated precision.");
      return;
    }
    const [packageCredits, usdToCadMicros, targetMarginBps, processorFeeBps, processorFixedCents, overheadCents] = parsed;
    const params = new URLSearchParams({
      range, scenario: "1", packageCredits: String(packageCredits), usdToCadMicros: String(usdToCadMicros),
      targetMarginBps: String(targetMarginBps), processorFeeBps: String(processorFeeBps),
      processorFixedCents: String(processorFixedCents), overheadCents: String(overheadCents),
    });
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await fetch(`/api/admin/contractor-ai-economics?${params}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to calculate the scenario.");
      const estimate = data.payAsYouGoScenario;
      if (estimate?.status !== "illustrative") throw new Error(estimate?.reason || "The scenario is unavailable.");
      if (!Number.isSafeInteger(estimate.providerCostCadCents) || !Number.isSafeInteger(estimate.minimumPriceCadCents)) {
        throw new Error("The scenario response is invalid.");
      }
      setResult(estimate);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to calculate the scenario.");
    } finally { setBusy(false); }
  };
  const money = (cents: number) => (cents / 100).toLocaleString("en-CA", { style: "currency", currency: "CAD" });

  return <section id="ai-economics" className="rounded-xl border border-rose-100 bg-white p-6 shadow-sm">
    <h2 className="text-xl font-semibold text-slate-900">AI credit cost scenario</h2>
    <p className="mt-2 text-sm text-slate-600">Illustrative only: enter your own assumptions. Recorded provider costs are calculated from configured rates, not reconciled invoices; they must be verified. No prices are approved, saved or activated here. Taxes and other costs not entered are excluded.</p>
    <form onSubmit={calculate} className="mt-4 grid gap-3 sm:grid-cols-2">
      <label className="text-sm font-medium">Usage sample
        <select disabled={busy} value={range} onChange={(event) => { setRange(event.target.value); setResult(null); }} className="mt-1 block w-full rounded-lg border p-2">
          <option value="30d">Last 30 days</option><option value="90d">Last 90 days</option>
        </select>
      </label>
      {fields.map((field) => <label key={field.key} className="text-sm font-medium">{field.label}
        <input required disabled={busy} inputMode="decimal" value={values[field.key]} onChange={(event) => {
          setValues((current) => ({ ...current, [field.key]: event.target.value })); setResult(null);
        }} className="mt-1 block w-full rounded-lg border p-2" />
      </label>)}
      <button disabled={busy} className="w-fit rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Calculating..." : "Calculate illustration"}</button>
    </form>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    {result && <p role="status" className="mt-3 text-sm">Illustrative provider cost: <strong>{money(result.providerCostCadCents)}</strong>. Illustrative minimum to meet the entered margin and costs: <strong>{money(result.minimumPriceCadCents)}</strong>. This is not an approved price.</p>}
  </section>;
}
