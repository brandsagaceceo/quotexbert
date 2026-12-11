"use client";

import { useCallback, useEffect, useState } from "react";

type Kind = "renovation" | "maintenance" | "future_plan";
type CostBasis = "actual" | "estimated" | "unspecified";
type RecordEntry = { id: string; kind: Kind; title: string; occurredOn: string | null; contractorName: string; costCents: number | null; costBasis?: CostBasis; projectId?: string | null; notes: string };
type ConfirmedCompletion = { id: string; title: string; completedAt: string };
type Draft = { id: string | null; kind: Kind; title: string; occurredOn: string; contractorName: string; amount: string; costBasis: CostBasis; notes: string };
const emptyDraft: Draft = { id: null, kind: "renovation", title: "", occurredOn: "", contractorName: "", amount: "", costBasis: "unspecified", notes: "" };

export default function PropertyHistory({ propertyId, projects = [], onlyProjectId, confirmedCompletions = [] }: {
  propertyId: string; projects?: { id: string; title: string }[]; onlyProjectId?: string;
  confirmedCompletions?: ConfirmedCompletion[];
}) {
  const [records, setRecords] = useState<RecordEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [costBasisEnabled, setCostBasisEnabled] = useState(false);
  const [projectLinksEnabled, setProjectLinksEnabled] = useState(false);
  const url = `/api/homeowner/properties/${encodeURIComponent(propertyId)}/records`;
  const load = useCallback(async (next?: string) => {
    setBusy(true); setError("");
    try {
      const query = new URLSearchParams();
      if (next) query.set("cursor", next);
      if (onlyProjectId) query.set("projectId", onlyProjectId);
      const response = await fetch(query.size ? `${url}?${query.toString()}` : url);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load property history.");
      setRecords((current) => next ? [...current, ...data.records] : data.records);
      setCostBasisEnabled(Boolean(data.costBasisEnabled));
      setProjectLinksEnabled(Boolean(data.projectLinksEnabled));
      setCursor(data.nextCursor); setLoaded(true);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not load property history."); }
    finally { setBusy(false); }
  }, [url, onlyProjectId]);
  useEffect(() => { void load(); }, [load]);
  const change = async (method: "POST" | "PATCH" | "DELETE", body: object) => {
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save history.");
      await load(); return true;
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not save history."); return false; }
    finally { setBusy(false); }
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const amount = draft.amount.trim();
    if (amount && !/^\d{1,8}(?:\.\d{1,2})?$/.test(amount)) { setError("Enter a non-negative CAD amount with at most two decimal places."); return; }
    const [whole, fraction = ""] = amount.split(".");
    const costCents = amount ? Number(whole) * 100 + Number(fraction.padEnd(2, "0")) : null;
    if (costCents !== null && costCents > 2_147_483_647) { setError("Amount is too large."); return; }
    if (costBasisEnabled && costCents === null && draft.costBasis !== "unspecified") { setError("Enter an amount or choose an unspecified amount type."); return; }
    const { costBasis, ...fields } = draft;
    if (await change(draft.id ? "PATCH" : "POST", { ...fields, ...(costBasisEnabled ? { costBasis } : {}), occurredOn: draft.occurredOn || null, costCents }))
      setDraft(emptyDraft);
  };
  const remove = async (record: RecordEntry) => {
    if (!confirm(`Delete the "${record.title}" history record?`)) return;
    if (await change("DELETE", { id: record.id }) && draft.id === record.id) setDraft(emptyDraft);
  };
  const linkProject = async (record: RecordEntry, projectId: string) => {
    setBusy(true); setError("");
    try {
      const response = await fetch(`${url}/${encodeURIComponent(record.id)}/project`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId: projectId || null }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update the project link.");
      await load();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not update the project link."); }
    finally { setBusy(false); }
  };
  return <section className="mt-3 border-t pt-3" aria-label="Private property history">
    <h4 className="font-semibold">{onlyProjectId ? "Project history" : "Private property history"}</h4>
    <p className="text-sm text-gray-600">Manually recorded details are unverified. {costBasisEnabled ? "Label amounts as actual or estimated when known." : "Use notes to distinguish actual costs from estimates."} This does not store documents or photographs.</p>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {!loaded && error && <button type="button" disabled={busy} onClick={() => void load()} className="text-sm text-rose-700 underline">Retry</button>}
    {confirmedCompletions.length > 0 && <div className="mt-3 rounded border border-green-200 bg-green-50 p-3 text-sm">
      <h5 className="font-semibold">Homeowner-confirmed job completions</h5>
      <ul className="mt-1 space-y-1">
        {confirmedCompletions.map((completion) => <li key={completion.id}>{completion.title} · {completion.completedAt.slice(0, 10)}</li>)}
      </ul>
      <p className="mt-1 text-gray-600">These dates come from existing completed jobs linked by you to this property. No costs are inferred.</p>
    </div>}
    {loaded && <>
      <ul className="mt-3 space-y-2">{records.map((record) => <li key={record.id} className="rounded border p-2 text-sm">
        <p className="font-semibold">{record.title}</p>
        <p>{record.kind.replace("_", " ")} · {record.occurredOn || "Date not recorded"}</p>
        {record.contractorName && <p>Contractor: {record.contractorName}</p>}
        {record.costCents !== null && <p>{costBasisEnabled ? record.costBasis === "actual" ? "Actual cost" : record.costBasis === "estimated" ? "Estimated cost" : "Amount (type not specified)" : "Amount"}: {new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(record.costCents / 100)}</p>}
        {record.notes && <p className="whitespace-pre-wrap">{record.notes}</p>}
        {projectLinksEnabled && !onlyProjectId && <label className="mt-2 block">Project
          <select aria-label={`Project for ${record.title}`} disabled={busy} className="mt-1 block w-full rounded border p-2" value={record.projectId || ""} onChange={(event) => void linkProject(record, event.target.value)}>
            <option value="">Property only</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
          </select>
        </label>}
        {!onlyProjectId && <div className="mt-2 flex gap-4">
          <button type="button" disabled={busy} className="text-rose-700 underline" onClick={() => setDraft({ ...record, costBasis: record.costBasis || "unspecified", occurredOn: record.occurredOn || "", amount: record.costCents === null ? "" : (record.costCents / 100).toFixed(2) })}>Edit</button>
          <button type="button" disabled={busy} className="text-rose-700 underline" onClick={() => void remove(record)}>Delete</button>
        </div>}
      </li>)}</ul>
      {onlyProjectId && records.length === 0 && <p className="mt-2 text-sm text-gray-600">No history entries are linked to this project.</p>}
      {onlyProjectId && <p className="mt-2 text-sm text-gray-600">Add, edit and link entries in the property organizer. Entries stay with their original property if a project moves.</p>}
      {cursor && <button type="button" disabled={busy} className="mt-2 text-sm text-rose-700 underline" onClick={() => void load(cursor)}>Load more records</button>}
      {!onlyProjectId && <form className="mt-3 space-y-2" onSubmit={save}>
        <h5 className="font-semibold">{draft.id ? "Edit record" : "Add history record"}</h5>
        <label className="block text-sm">Record type<select value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value as Kind })} className="mt-1 block rounded border p-2"><option value="renovation">Renovation</option><option value="maintenance">Maintenance</option><option value="future_plan">Future plan</option></select></label>
        <label className="block text-sm">Title<input required maxLength={120} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} className="mt-1 w-full rounded border p-2" /></label>
        <label className="block text-sm">Date (optional)<input type="date" value={draft.occurredOn} onChange={(event) => setDraft({ ...draft, occurredOn: event.target.value })} className="mt-1 block rounded border p-2" /></label>
        <label className="block text-sm">Contractor name (optional)<input maxLength={120} value={draft.contractorName} onChange={(event) => setDraft({ ...draft, contractorName: event.target.value })} className="mt-1 w-full rounded border p-2" /></label>
        <label className="block text-sm">Amount in CAD (optional)<input inputMode="decimal" value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: event.target.value })} className="mt-1 block rounded border p-2" /></label>
        {costBasisEnabled && <label className="block text-sm">Amount type<select value={draft.costBasis} onChange={(event) => setDraft({ ...draft, costBasis: event.target.value as CostBasis })} className="mt-1 block rounded border p-2"><option value="unspecified">Not specified</option><option value="actual">Actual cost</option><option value="estimated">Estimated cost</option></select></label>}
        <label className="block text-sm">Notes (optional)<textarea maxLength={2000} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} className="mt-1 w-full rounded border p-2" /></label>
        <div className="flex gap-3"><button type="submit" disabled={busy} className="rounded bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Working..." : "Save record"}</button>
          {draft.id && <button type="button" disabled={busy} className="text-sm underline" onClick={() => setDraft(emptyDraft)}>Cancel edit</button>}</div>
      </form>}
    </>}
  </section>;
}
