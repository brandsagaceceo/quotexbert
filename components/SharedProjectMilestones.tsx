"use client";

import { useCallback, useEffect, useState } from "react";

type SharedMilestone = {
  id: string; title: string; notes: string; plannedDate: string | null;
  status: string; updatedAt: string; homeownerConfirmed: boolean; contractorConfirmed: boolean;
};

export default function SharedProjectMilestones({ jobId }: { jobId: string }) {
  const [milestones, setMilestones] = useState<SharedMilestone[]>([]);
  const [role, setRole] = useState<"homeowner" | "contractor" | null>(null);
  const [canChange, setCanChange] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = `/api/jobs/${encodeURIComponent(jobId)}/shared-milestones`;

  const load = useCallback(async (next?: string) => {
    setBusy(true); setError("");
    try {
      const response = await fetch(next ? `${url}?cursor=${encodeURIComponent(next)}` : url);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load shared milestones.");
      setMilestones((current) => next ? [...current, ...data.milestones] : data.milestones);
      setRole(data.role); setCanChange(data.canChange); setCursor(data.nextCursor); setLoaded(true);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not load shared milestones."); }
    finally { setBusy(false); }
  }, [url]);
  useEffect(() => { void load(); }, [load]);

  const change = async (method: "PATCH" | "DELETE", milestone: SharedMilestone) => {
    if (method === "PATCH" && !confirm(`Confirm you have reviewed "${milestone.title}" and consider this milestone complete?`)) return;
    if (method === "DELETE" && !confirm(`Stop sharing "${milestone.title}"? Its confirmations will be removed.`)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ milestoneId: milestone.id, version: milestone.updatedAt }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update shared milestone.");
      await load();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not update shared milestone."); }
    finally { setBusy(false); }
  };

  return <section className="mt-4 rounded-lg border border-gray-200 bg-white p-3" aria-label="Shared milestones">
    <h4 className="font-semibold">Shared milestones</h4>
    <p className="mt-1 text-sm text-gray-600">Only milestones explicitly shared by the homeowner appear here. Editing a milestone invalidates its confirmations. Job changes can require the homeowner to share it again. A confirmation does not close the job or authorize payment.</p>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {error && <button type="button" disabled={busy} onClick={() => void load()} className="text-sm text-rose-700 underline">Reload</button>}
    {loaded && milestones.length === 0 && <p className="mt-2 text-sm">No milestones are currently shared.</p>}
    <ul className="mt-2 space-y-2">{milestones.map((milestone) => <li key={milestone.id} className="rounded border p-3 text-sm">
      <p className="font-semibold">{milestone.title}</p>
      <p>{milestone.plannedDate || "No planned date"} · {milestone.status.replace("_", " ")}</p>
      {milestone.notes && <p className="whitespace-pre-wrap">{milestone.notes}</p>}
      <p className="mt-1">Homeowner: {milestone.homeownerConfirmed ? "confirmed" : "not confirmed"} · Contractor: {milestone.contractorConfirmed ? "confirmed" : "not confirmed"}</p>
      <div className="mt-2 flex flex-wrap gap-3">
        {canChange && milestone.status === "completed" &&
          !(role === "homeowner" ? milestone.homeownerConfirmed : milestone.contractorConfirmed) &&
          <button type="button" disabled={busy} onClick={() => void change("PATCH", milestone)} className="text-rose-700 underline">Confirm milestone</button>}
        {role === "homeowner" && <button type="button" disabled={busy} onClick={() => void change("DELETE", milestone)} className="text-rose-700 underline">Stop sharing</button>}
      </div>
    </li>)}</ul>
    {cursor && <button type="button" disabled={busy} onClick={() => void load(cursor)} className="mt-2 text-sm text-rose-700 underline">Load more shared milestones</button>}
  </section>;
}
