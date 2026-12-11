"use client";

import { useCallback, useEffect, useState } from "react";
import SharedProjectMilestones from "@/components/SharedProjectMilestones";

type Status = "planned" | "in_progress" | "completed";
type Milestone = { id: string; title: string; notes: string; plannedDate: string | null; status: Status };
type Draft = { id: string | null; title: string; notes: string; plannedDate: string; status: Status };
const emptyDraft: Draft = { id: null, title: "", notes: "", plannedDate: "", status: "planned" };

export default function SavedProjectTimeline({ projectId, jobId, contractorPrivate = false }: { projectId: string; jobId?: string | null; contractorPrivate?: boolean }) {
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [showShared, setShowShared] = useState(false);
  const [sharedVersion, setSharedVersion] = useState(0);
  const url = `/api/saved-projects/${encodeURIComponent(projectId)}/milestones${contractorPrivate ? "?scope=contractor" : ""}`;

  const load = useCallback(async (cursor?: string) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(cursor ? `${url}${contractorPrivate ? "&" : "?"}cursor=${encodeURIComponent(cursor)}` : url);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load timeline.");
      setMilestones((current) => cursor ? [...current, ...data.milestones] : data.milestones);
      setNextCursor(data.nextCursor);
      setLoaded(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load timeline.");
    } finally { setBusy(false); }
  }, [url, contractorPrivate]);

  useEffect(() => { void load(); }, [load]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url, {
        method: draft.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save milestone.");
      setDraft(emptyDraft);
      await load();
      setSharedVersion((current) => current + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save milestone.");
    } finally { setBusy(false); }
  };

  const remove = async (milestone: Milestone) => {
    if (!confirm(contractorPrivate ? `Delete "${milestone.title}" from this private timeline?` : `Delete "${milestone.title}" from this timeline? Any sharing and confirmations will also be deleted.`)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url, {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: milestone.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not delete milestone.");
      if (draft.id === milestone.id) setDraft(emptyDraft);
      await load();
      setSharedVersion((current) => current + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not delete milestone.");
    } finally { setBusy(false); }
  };

  const share = async (milestone: Milestone) => {
    if (!jobId || !confirm(`Share "${milestone.title}", including its notes, with the assigned contractor? Existing confirmations will be reset.`)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/shared-milestones`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ milestoneId: milestone.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not share milestone.");
      setSharedVersion((current) => current + 1); setShowShared(true);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not share milestone."); }
    finally { setBusy(false); }
  };

  return (
    <section className="mt-4 border-t border-gray-200 pt-4" aria-label="Private project timeline">
      <h4 className="font-semibold text-gray-900">Private project timeline</h4>
      <p className="mt-1 text-sm text-gray-600">{contractorPrivate ? "Track your own planned dates and progress. These entries are private to your contractor account and are not sent to your customer." : "Track your own planned dates and progress. Entries remain private unless you explicitly share them; your own progress is not a contractor confirmation."}</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {!loaded && error && <button type="button" className="mt-2 text-sm text-rose-700 underline" disabled={busy} onClick={() => void load()}>Retry</button>}
      {loaded && milestones.length > 0 && <p className="mt-2 text-sm text-gray-700">
        {milestones.filter((milestone) => milestone.status === "completed").length} of {milestones.length} {nextCursor ? "loaded milestones" : "milestones"} marked complete by you.
      </p>}
      <ul className="mt-3 space-y-2">
        {milestones.map((milestone) => (
          <li key={milestone.id} className="rounded border border-gray-200 p-3 text-sm">
            <p className="font-semibold">{milestone.title}</p>
            <p>{milestone.plannedDate || "No planned date"} · {milestone.status.replace("_", " ")}</p>
            {milestone.notes && <p className="whitespace-pre-wrap">{milestone.notes}</p>}
            <div className="mt-2 flex gap-4">
              <button type="button" className="text-rose-700 underline" disabled={busy} onClick={() => setDraft({ ...milestone, plannedDate: milestone.plannedDate || "" })}>Edit</button>
              <button type="button" className="text-rose-700 underline" disabled={busy} onClick={() => void remove(milestone)}>Delete</button>
              {!contractorPrivate && jobId && <button type="button" className="text-rose-700 underline" disabled={busy} onClick={() => void share(milestone)}>Share with contractor</button>}
            </div>
          </li>
        ))}
      </ul>
      {nextCursor && <button type="button" disabled={busy} className="mt-2 text-sm text-rose-700 underline" onClick={() => void load(nextCursor)}>Load more milestones</button>}
      {loaded && <form className="mt-4 space-y-3" onSubmit={save}>
        <h5 className="text-sm font-semibold">{draft.id ? "Edit milestone" : "Add milestone"}</h5>
        <label className="block text-sm">Title
          <input required maxLength={120} className="mt-1 w-full rounded border p-2" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
        </label>
        <label className="block text-sm">Planned date (optional)
          <input type="date" className="mt-1 block rounded border p-2" value={draft.plannedDate} onChange={(event) => setDraft({ ...draft, plannedDate: event.target.value })} />
        </label>
        <label className="block text-sm">Your progress
          <select className="mt-1 block rounded border p-2" value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as Status })}>
            <option value="planned">Planned</option><option value="in_progress">In progress</option><option value="completed">Completed</option>
          </select>
        </label>
        <label className="block text-sm">Notes (optional)
          <textarea maxLength={2000} className="mt-1 w-full rounded border p-2" value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} />
        </label>
        <div className="flex gap-3">
          <button type="submit" disabled={busy} className="rounded bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Working..." : "Save milestone"}</button>
          {draft.id && <button type="button" disabled={busy} className="text-sm underline" onClick={() => setDraft(emptyDraft)}>Cancel edit</button>}
        </div>
      </form>}
      {!contractorPrivate && jobId && <button type="button" className="mt-3 text-sm font-semibold text-rose-700 underline" onClick={() => setShowShared((current) => !current)}>{showShared ? "Hide shared milestones" : "View shared milestones"}</button>}
      {!contractorPrivate && jobId && showShared && <SharedProjectMilestones key={sharedVersion} jobId={jobId} />}
    </section>
  );
}
