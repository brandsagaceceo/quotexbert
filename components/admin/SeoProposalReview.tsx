"use client";

import { useCallback, useEffect, useState } from "react";

interface Proposal {
  id: string;
  updatedAt: string;
  baseUpdatedAt: string;
  reason: string | null;
  proposedData: unknown;
  article: {
    title: string;
    status: string;
    updatedAt: string;
    content: string;
    excerpt: string;
    seoTitle: string;
    seoDescription: string;
    tags: string;
    affiliateProductIds: string;
  } | null;
}

export function SeoProposalReview({ onChanged }: { onChanged: () => Promise<void> }) {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewed, setReviewed] = useState<Record<string, boolean>>({});

  const refresh = useCallback(async () => {
    const response = await fetch("/api/admin/seo-articles/proposals", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load guide updates.");
    setProposals(data.proposals);
    setReviewed({});
  }, []);

  useEffect(() => {
    refresh()
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Unable to load guide updates."))
      .finally(() => setLoading(false));
  }, [refresh]);

  async function review(proposal: Proposal, action: "approve" | "reject") {
    if (busy) return;
    if (!window.confirm(action === "approve"
      ? "Apply this reviewed change to the published article now?"
      : "Reject this guide update without changing the article?")) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/seo-articles/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: proposal.id, updatedAt: proposal.updatedAt, action,
          ...(action === "approve" ? { reviewedData: proposal.proposedData } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to review guide update.");
      setMessage(action === "approve" ? "The published article was updated." : "The guide update was rejected.");
      try {
        await refresh();
        await onChanged();
      } catch {
        setError("The review was saved, but the page could not refresh. Reload before continuing.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to review guide update.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="guide-updates" className="mb-6 rounded-lg border border-rose-100 bg-white p-4 text-sm text-slate-700">
      <h2 className="font-bold text-slate-900">Published guide update proposals</h2>
      <p className="mt-1">Compare the current and proposed article carefully. Approving an update changes the published article immediately; it does not use the automatic scheduler.</p>
      {loading && <p role="status" className="mt-2">Loading guide updates...</p>}
      {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
      {message && <p role="status" className="mt-2 text-green-700">{message}</p>}
      {!loading && !error && !proposals.length && <p className="mt-2">No pending guide updates.</p>}
      <div className="mt-3 space-y-4">
        {proposals.map((proposal) => {
          const current = proposal.article;
          const stale = !current || current.status !== "published" || current.updatedAt !== proposal.baseUpdatedAt;
          return (
            <article key={proposal.id} className="rounded border border-slate-200 p-3">
              <h3 className="font-semibold">{current?.title || "Article unavailable"}</h3>
              {proposal.reason && <p className="mt-1">{proposal.reason}</p>}
              {stale && <p className="mt-2 text-amber-800">The article changed or is unavailable. Reject this proposal and create a fresh one.</p>}
              <details className="mt-2">
                <summary className="cursor-pointer font-semibold">Compare current and proposed content</summary>
                <div className="mt-2 grid gap-3 lg:grid-cols-2">
                  <div><h4 className="font-semibold">Current article</h4><pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-2">{current ? JSON.stringify(current, null, 2) : "Unavailable"}</pre></div>
                  <div><h4 className="font-semibold">Proposed update</h4><pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-2">{JSON.stringify(proposal.proposedData, null, 2)}</pre></div>
                </div>
              </details>
              <label className="mt-3 block">
                <input type="checkbox" checked={reviewed[proposal.id] === true} onChange={(event) => setReviewed((prev) => ({ ...prev, [proposal.id]: event.target.checked }))} /> I reviewed the current and proposed content, product claims and rights.
              </label>
              <div className="mt-2 flex gap-2">
                <button type="button" disabled={busy || stale || !reviewed[proposal.id]} onClick={() => void review(proposal, "approve")} className="rounded bg-brand px-3 py-2 font-semibold text-white disabled:opacity-50">Approve and update published article</button>
                <button type="button" disabled={busy} onClick={() => void review(proposal, "reject")} className="rounded border border-slate-300 px-3 py-2 font-semibold disabled:opacity-50">Reject update</button>
              </div>
            </article>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-slate-500">Showing up to 50 pending proposals.</p>
    </section>
  );
}
