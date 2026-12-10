"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type FollowUp = { quoteId: string; dueAt: string; title: string; jobTitle: string; status: string };

export default function QuoteFollowUpQueue() {
  const [followUps, setFollowUps] = useState<FollowUp[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/contractor/quote-follow-ups", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 503) { setUnavailable(data.error || "Quote follow-ups are not enabled."); return; }
        if (!response.ok) throw new Error(data.error || "Unable to load quote follow-ups.");
        if (!Array.isArray(data.followUps)) throw new Error("Invalid quote follow-up response.");
        setFollowUps(data.followUps); setHasMore(data.hasMore === true); setRemindersEnabled(data.remindersEnabled === true);
      })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load quote follow-ups."); });
    return () => controller.abort();
  }, []);
  return <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
    <h2 className="text-lg font-bold">Quote follow-ups</h2>
    <p className="mt-1 text-sm text-slate-600">Overdue and next seven days. {remindersEnabled ? "A scheduled check can create in-app reminders when due." : "Check manually; in-app reminders are unavailable."} No customer messages are sent.</p>
    {!followUps && !error && !unavailable && <p role="status" className="mt-2 text-sm">Loading quote follow-ups...</p>}
    {unavailable && <p role="status" className="mt-2 text-sm text-slate-600">{unavailable}</p>}
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {followUps?.length === 0 && <p className="mt-2 text-sm text-slate-600">No quote follow-ups due.</p>}
    {hasMore && <p className="mt-2 text-sm text-amber-800">Showing the first 20 quote follow-ups.</p>}
    <ul className="mt-2 space-y-2 text-sm">{followUps?.map((followUp) => <li key={followUp.quoteId} className="rounded bg-slate-50 p-3">
      <Link href={`/contractor/quotes?quoteId=${encodeURIComponent(followUp.quoteId)}`} className="font-semibold text-rose-700 underline">{followUp.jobTitle} — {followUp.title}</Link>
      <p className="text-slate-600">{followUp.status} · {new Date(followUp.dueAt).toLocaleString()}</p>
    </li>)}</ul>
  </section>;
}
