"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import CreditAdjustments from "./CreditAdjustments";
import Subscribers from "./Subscribers";
import PlanDraft from "./PlanDraft";
import AiEconomicsScenario from "./AiEconomicsScenario";

interface RevenueData {
  flags: { label: string; enabled: boolean }[];
  plans: { id: string; name: string; categoryGroupIds: readonly string[]; monthlyLeadCredits: number; monthlyAiCredits: number }[];
  categories: { id: string; name: string; categories: { id: string; name: string }[] }[];
  invoiceRecords: { id: string; amount: number; stripeInvoiceId: string; createdAt: string }[] | null;
  invoiceError: string | null;
  leadPurchaseRecords: { id: string; creditsDelta: number; purchaseId: string | null; createdAt: string }[] | null;
  leadPurchaseError: string | null;
}

const links = [
  { title: "Plans & entitlements", href: "#plans" },
  { title: "Lead pricing", href: "/admin/lead-pricing" },
  { title: "Credit balances", href: "#credits" },
  { title: "AI credit cost scenario", href: "#ai-economics" },
  { title: "Invalid lead refunds", href: "/admin/lead-credit-refunds" },
  { title: "Revenue records", href: "#records" },
  { title: "Acquisition planning", href: "#acquisition" },
  { title: "Subscribers & trials", href: "#subscribers" },
  { title: "Billing readiness", href: "#readiness" },
];

export default function RevenueCentrePage() {
  const [data, setData] = useState<RevenueData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [assumedRevenue, setAssumedRevenue] = useState("");
  const [percentage, setPercentage] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch("/api/admin/revenue", { cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Unable to load the Revenue Centre.");
        if (active) setData(result);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Unable to load the Revenue Centre.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  const assumedAmount = Number(assumedRevenue);
  const assumedPercentage = Number(percentage);
  const validScenario = assumedRevenue.trim() !== "" && percentage.trim() !== "" &&
    Number.isFinite(assumedAmount) && assumedAmount >= 0 && assumedAmount <= 1_000_000_000 &&
    Number.isFinite(assumedPercentage) && assumedPercentage >= 0 && assumedPercentage <= 100;
  const scenarioCents = validScenario
    ? Math.round(Math.round(assumedAmount * 100) * assumedPercentage / 100)
    : null;

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-7xl space-y-6">
        <Link href="/admin" className="text-sm font-semibold text-brand hover:underline">← Admin dashboard</Link>
        <header className="rounded-2xl bg-brand-dark p-7 text-white">
          <p className="text-sm font-semibold uppercase tracking-wide text-rose-100">QuoteXbert administration</p>
          <h1 className="mt-2 text-3xl font-bold">Revenue Management Centre</h1>
          <p className="mt-2 max-w-3xl text-sm text-rose-50">Review existing billing workflows, separate credit balances and readiness. No pricing, payment or acquisition spending is activated here.</p>
        </header>
        {loading && <p className="text-slate-600">Checking administrator access and loading records…</p>}
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">{error}</p>}
        {data && <>
          <nav aria-label="Revenue management sections" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {links.map((link) => <Link key={link.href} href={link.href} className="rounded-xl border border-rose-100 bg-white p-4 text-sm font-semibold text-brand shadow-sm hover:border-brand">{link.title} →</Link>)}
          </nav>

          <section id="plans" className="rounded-xl border border-rose-100 bg-white p-6 shadow-sm">
            <h2 className="text-xl font-semibold text-slate-900">Plans, categories and entitlements</h2>
            <p className="mt-2 text-sm text-slate-600">Existing proposed configurations are shown for review only. Prices are not approved, and changing plans, entitlements, trials or offers is not available here.</p>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {data.plans.map((plan) => <article key={plan.id} className="rounded-lg border border-slate-200 p-4">
                <h3 className="font-semibold text-slate-900">{plan.name}</h3>
                <p className="mt-1 text-sm text-slate-600">{plan.categoryGroupIds.map((id) => data.categories.find((category) => category.id === id)?.name || id).join(", ")}</p>
                <p className="mt-2 text-xs text-slate-500">Proposed monthly allowances: {plan.monthlyLeadCredits.toLocaleString()} lead / {plan.monthlyAiCredits.toLocaleString()} AI credits</p>
              </article>)}
            </div>
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer font-semibold text-brand">View existing category groups</summary>
              <ul className="mt-3 space-y-2 text-slate-600">{data.categories.map((group) => <li key={group.id}><strong>{group.name}:</strong> {group.categories.map((category) => category.name).join(", ")}</li>)}</ul>
            </details>
            <PlanDraft categories={data.categories} />
          </section>

          <Subscribers />

          <CreditAdjustments enabled={data.flags.some((flag) => flag.label === "Administrative adjustments" && flag.enabled)} />
          <AiEconomicsScenario />

          <section id="records" className="rounded-xl border border-rose-100 bg-white p-6 shadow-sm">
            <h2 className="text-xl font-semibold text-slate-900">Recorded billing activity</h2>
            <p className="mt-2 text-sm text-slate-600">These are existing database records, not reconciled collected revenue. Invoice retries may duplicate entries; currencies, taxes, refunds and disputes require reconciliation. No total is calculated.</p>
            <div className="mt-5 grid gap-6 lg:grid-cols-2">
              <div><h3 className="font-semibold">Recent subscription invoice entries</h3>
                {data.invoiceError ? <p role="alert" className="mt-2 text-sm text-red-700">{data.invoiceError}</p> :
                  data.invoiceRecords?.length ? <ul className="mt-2 space-y-2 text-sm">{data.invoiceRecords.map((record) =>
                    <li key={record.id} className="rounded-lg bg-slate-50 p-3">Recorded amount: {record.amount.toFixed(2)} (currency unverified)<br />Invoice: {record.stripeInvoiceId}<br />{new Date(record.createdAt).toLocaleString()}</li>)}</ul> :
                    <p className="mt-2 text-sm text-slate-500">No matching recorded entries.</p>}
              </div>
              <div><h3 className="font-semibold">Recent lead-credit purchase allocations</h3>
                <p className="mt-1 text-xs text-slate-500">Credits allocated, not a payment amount or revenue total.</p>
                {data.leadPurchaseError ? <p className="mt-2 text-sm text-slate-600">{data.leadPurchaseError}</p> :
                  data.leadPurchaseRecords?.length ? <ul className="mt-2 space-y-2 text-sm">{data.leadPurchaseRecords.map((record) =>
                    <li key={record.id} className="rounded-lg bg-slate-50 p-3">{record.creditsDelta.toLocaleString()} lead credits<br />Purchase reference: {record.purchaseId || "Unavailable"}<br />{new Date(record.createdAt).toLocaleString()}</li>)}</ul> :
                    <p className="mt-2 text-sm text-slate-500">No matching recorded allocations.</p>}
              </div>
            </div>
          </section>

          <section id="acquisition" className="rounded-xl border border-rose-100 bg-white p-6 shadow-sm">
            <h2 className="text-xl font-semibold text-slate-900">Acquisition budget scenario</h2>
            <p className="mt-2 text-sm text-slate-600">Enter your own hypothetical CAD revenue and proposed reinvestment percentage. This is not collected revenue, an approved budget or an automatic spend. Values are not saved.</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium">Assumed revenue (CAD)
                <input type="number" min="0" max="1000000000" step="0.01" value={assumedRevenue} onChange={(event) => setAssumedRevenue(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" />
              </label>
              <label className="text-sm font-medium">Proposed reinvestment (%)
                <input type="number" min="0" max="100" step="0.01" value={percentage} onChange={(event) => setPercentage(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" />
              </label>
            </div>
            {scenarioCents !== null && <p className="mt-4 font-semibold text-brand">Illustrative allocation: {(scenarioCents / 100).toLocaleString("en-CA", { style: "currency", currency: "CAD" })}</p>}
          </section>

          <section id="readiness" className="rounded-xl border border-rose-100 bg-white p-6 shadow-sm">
            <h2 className="text-xl font-semibold text-slate-900">Feature gates and readiness</h2>
            <p className="mt-2 text-sm text-slate-600">Effective settings for this deployment only. An enabled flag does not establish payment readiness, migration status or approval.</p>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{data.flags.map((flag) => <li key={flag.label} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
              <span>{flag.label}</span><span className={flag.enabled ? "font-semibold text-green-700" : "font-semibold text-amber-800"}>{flag.enabled ? "Enabled" : "Not enabled"}</span>
            </li>)}</ul>
            <p className="mt-4 text-sm text-slate-600">Existing entitlement and webhook reviews: <Link className="font-semibold text-brand underline" href="/admin/entitlements">open diagnostics</Link>. Trial, promotion and plan changes remain pending approval and implementation.</p>
          </section>
        </>}
      </div>
    </main>
  );
}
