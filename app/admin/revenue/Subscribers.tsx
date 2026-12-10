"use client";

import { useState } from "react";

interface Subscription {
  id: string; category: string; status: string; currentPeriodEnd: string | null;
  trialStart: string | null; trialEnd: string | null; cancelAtPeriodEnd: boolean;
  canClaimLeads: boolean; canViewLeads: boolean; monthlyLeadLimit: number;
}
interface Subscriber {
  id: string; email: string; name: string | null; role: string | null; isActive: boolean;
  subscriptionPlan: string | null; subscriptionStatus: string | null; subscriptionCurrentPeriodEnd: string | null;
  subscriptions: Subscription[]; subscriptionsTruncated: boolean;
  introductoryTrial: { proposedPlanId: string; status: string; trialStart: string | null; trialEnd: string | null } | null;
}
interface Result { subscribers: Subscriber[]; nextCursor: string | null; trialsReady: boolean }

const date = (value: string | null) => value ? new Date(value).toLocaleDateString() : "Not recorded";

export default function Subscribers() {
  const [search, setSearch] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function load(query: string, cursor?: string) {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/revenue/subscribers", {
        method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ search: query, cursor }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Unable to load subscriber records.");
      setResult(payload);
      setActiveSearch(query);
    } catch (loadError) {
      setResult(null);
      setError(loadError instanceof Error ? loadError.message : "Unable to load subscriber records.");
    } finally { setLoading(false); }
  }

  return <section id="subscribers" className="rounded-xl border border-rose-100 bg-white p-6 shadow-sm">
    <h2 className="text-xl font-semibold text-slate-900">Subscribers and trials</h2>
    <p className="mt-2 text-sm text-slate-600">Read-only local records, not verified Stripe billing or collected revenue. One person may have multiple category records. Legacy and test records may be included; no subscription or trial can be changed here.</p>
    <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void load(search); }}>
      <label className="text-sm font-medium">Exact email or contractor ID (optional)
        <input value={search} maxLength={254} onChange={(event) => setSearch(event.target.value)} className="mt-1 block w-72 max-w-full rounded-lg border border-slate-300 p-2" />
      </label>
      <button disabled={loading} className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{loading ? "Loading…" : "Find records"}</button>
    </form>
    {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
    {result && <div className="mt-4 space-y-4">
      {!result.trialsReady && <p className="text-sm text-amber-800">Introductory trial records are unavailable until their database readiness flag is enabled; trial-only accounts may not appear.</p>}
      {!result.subscribers.length && <p className="text-sm text-slate-600">No matching local records.</p>}
      {result.subscribers.map((subscriber) => <article key={subscriber.id} className="rounded-lg border border-slate-200 p-4 text-sm">
        <h3 className="font-semibold">{subscriber.name || subscriber.email} ({subscriber.email})</h3>
        <p className="mt-1 text-slate-600">ID: {subscriber.id} · Role: {subscriber.role || "Not recorded"} · Account: {subscriber.isActive ? "Active" : "Inactive"}</p>
        <p className="mt-1 text-slate-600">Legacy plan: {subscriber.subscriptionPlan || "Not recorded"} · Status: {subscriber.subscriptionStatus || "Not recorded"} · Period end: {date(subscriber.subscriptionCurrentPeriodEnd)}</p>
        {result.trialsReady && <p className="mt-1 text-slate-600">Introductory trial: {subscriber.introductoryTrial ? `${subscriber.introductoryTrial.status} · ${subscriber.introductoryTrial.proposedPlanId} · ${date(subscriber.introductoryTrial.trialStart)} to ${date(subscriber.introductoryTrial.trialEnd)}` : "No local record"}</p>}
        <ul className="mt-3 space-y-2">{subscriber.subscriptions.map((sub) => <li key={sub.id} className="rounded bg-slate-50 p-3">
          <strong>{sub.category}</strong> · Local status: {sub.status} · Period end: {date(sub.currentPeriodEnd)} · Cancel at period end: {sub.cancelAtPeriodEnd ? "Yes" : "No"}<br />
          Trial: {date(sub.trialStart)} to {date(sub.trialEnd)} · Stored view/claim flags: {sub.canViewLeads ? "Yes" : "No"} / {sub.canClaimLeads ? "Yes" : "No"} · Stored monthly limit: {sub.monthlyLeadLimit}
        </li>)}</ul>
        {subscriber.subscriptionsTruncated && <p className="mt-2 text-amber-800">Only the first 50 category records are shown; use diagnostics for the remainder.</p>}
      </article>)}
      {result.nextCursor && <button type="button" disabled={loading} onClick={() => void load(activeSearch, result.nextCursor || undefined)} className="rounded-lg border border-brand px-4 py-2 text-sm font-semibold text-brand disabled:opacity-50">Next page</button>}
    </div>}
  </section>;
}
