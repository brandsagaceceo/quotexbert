"use client";

import { useEffect, useState } from "react";

function localDateTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const part = (number: number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T${part(date.getHours())}:${part(date.getMinutes())}:${part(date.getSeconds())}`;
}

export default function QuoteFollowUp({ quoteId, onDirtyChange }: { quoteId: string; onDirtyChange: (dirty: boolean) => void }) {
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(false);
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  const [exists, setExists] = useState(false);
  const [dueAt, setDueAt] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const url = `/api/quotes/${encodeURIComponent(quoteId)}/follow-up`;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setAvailable(false); setError(""); setNotice("");
    fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load quote follow-up.");
        if (data.followUp !== null && (typeof data.followUp?.dueAt !== "string" || typeof data.followUp?.note !== "string")) {
          throw new Error("Invalid quote follow-up response.");
        }
        if (!controller.signal.aborted) {
          setExists(Boolean(data.followUp));
          setDueAt(data.followUp ? localDateTime(data.followUp.dueAt) : "");
          setNote(data.followUp?.note || "");
          setRemindersEnabled(data.remindersEnabled === true);
          setAvailable(true);
        }
      })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load quote follow-up."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [url]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const date = new Date(dueAt);
    if (!dueAt || !Number.isFinite(date.getTime())) { setError("Enter a valid follow-up date."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dueAt: date.toISOString(), note }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save follow-up.");
      setExists(true); onDirtyChange(false); setNotice("Follow-up saved privately. No message or reminder was sent.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save follow-up."); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (busy || !window.confirm("Remove this quote follow-up?")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(url, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to remove follow-up.");
      setExists(false); setDueAt(""); setNote(""); onDirtyChange(false); setNotice("Follow-up removed.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to remove follow-up."); }
    finally { setBusy(false); }
  };

  return <section className="rounded-lg border border-slate-200 p-4">
    <h3 className="font-semibold text-slate-900">Private quote follow-up</h3>
    <p className="mt-1 text-sm text-slate-600">{remindersEnabled ? "When due, a scheduled check can create an in-app reminder for you; check the dashboard queue too." : "Check the dashboard queue manually; in-app reminders are unavailable."} No customer message is sent. Save changes before switching quotes.</p>
    {loading && <p role="status" className="mt-2 text-sm">Loading follow-up...</p>}
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-2 text-sm text-green-700">{notice}</p>}
    {!loading && available && <form onSubmit={save} className="mt-3 space-y-3">
      <fieldset disabled={busy} className="space-y-3">
        <label className="block text-sm">Follow-up date and time (your device time)
          <input required type="datetime-local" step="1" value={dueAt} onChange={(event) => { setDueAt(event.target.value); onDirtyChange(true); }} className="mt-1 w-full rounded border p-2" />
        </label>
        <label className="block text-sm">Private note (optional)
          <textarea maxLength={1000} value={note} onChange={(event) => { setNote(event.target.value); onDirtyChange(true); }} className="mt-1 w-full rounded border p-2" />
        </label>
        <div className="flex flex-wrap gap-3">
          <button className="rounded bg-rose-700 px-3 py-2 text-sm font-semibold text-white">Save follow-up</button>
          {exists && <button type="button" onClick={remove} className="text-sm font-semibold text-rose-700 underline">Remove follow-up</button>}
        </div>
      </fieldset>
    </form>}
  </section>;
}
