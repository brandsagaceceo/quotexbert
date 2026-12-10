"use client";

import { useState } from "react";

type Note = { id: string; body: string; createdAt: string };

export function CustomerNoteHistory({ customerId }: { customerId: string }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const base = `/api/contractor/customers/${encodeURIComponent(customerId)}/notes`;

  const load = async () => {
    const response = await fetch(base, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to load notes.");
    if (!Array.isArray(result.notes)) throw new Error("Invalid notes response.");
    setNotes(result.notes); setHasMore(result.hasMore === true);
  };
  const show = async () => {
    if (open) { setOpen(false); return; }
    setOpen(true); setBusy(true); setError("");
    try { await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load notes."); }
    finally { setBusy(false); }
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !body.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to save note.");
      setBody(""); setNotice("Note saved privately.");
      try { await load(); } catch { setError("Note was saved, but the history could not be refreshed. Reopen it to retry."); }
    } catch (cause) { setError(`${cause instanceof Error ? cause.message : "Unable to save note."} Reopen history before retrying if the result is uncertain.`); }
    finally { setBusy(false); }
  };
  const remove = async (id: string) => {
    if (busy || !window.confirm("Delete this private note?")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`${base}/${encodeURIComponent(id)}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to delete note.");
      setNotice("Note deleted.");
      try { await load(); } catch { setError("Note was deleted, but the history could not be refreshed. Reopen it to retry."); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to delete note."); }
    finally { setBusy(false); }
  };
  return <section className="mt-3 border-t pt-3">
    <button type="button" disabled={busy} onClick={() => void show()} className="text-sm font-semibold text-rose-700 underline disabled:opacity-50" aria-expanded={open}>
      {open ? "Hide note history" : "Show note history"}
    </button>
    {open && <div className="mt-2 space-y-3">
      <p className="text-sm text-slate-600">Dated private notes are separate from the editable customer summary. Nothing is sent to the customer.</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      <form onSubmit={save} className="space-y-2">
        <label className="block text-sm">New private note
          <textarea maxLength={2000} value={body} onChange={(event) => setBody(event.target.value)} className="mt-1 block w-full rounded border p-2" />
        </label>
        <button disabled={busy || !body.trim()} className="rounded bg-slate-700 px-3 py-1 text-sm font-semibold text-white disabled:opacity-50">Add note</button>
      </form>
      {busy && <p role="status" className="text-sm">Loading...</p>}
      {hasMore && <p className="text-sm text-amber-800">Showing the latest 100 notes.</p>}
      {notes && !notes.length && <p className="text-sm text-slate-600">No dated notes yet.</p>}
      <ul className="space-y-2">{notes?.map((note) => <li key={note.id} className="rounded bg-slate-50 p-2 text-sm">
        <p className="text-slate-500">{new Date(note.createdAt).toLocaleString()}</p>
        <p className="whitespace-pre-wrap break-words">{note.body}</p>
        <button type="button" disabled={busy} onClick={() => void remove(note.id)} className="mt-1 font-semibold text-rose-700 underline disabled:opacity-50">Delete note</button>
      </li>)}</ul>
    </div>}
  </section>;
}
