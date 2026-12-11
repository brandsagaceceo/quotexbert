"use client";

import { useEffect, useRef, useState } from "react";

type Preview = { title: string; plannedDate: string | null };

export default function CustomerMilestoneConfirmationPage() {
  const [token, setToken] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const initialToken = useRef<string | null>(null);

  useEffect(() => {
    if (initialToken.current === null) {
      initialToken.current = window.location.hash.slice(1);
      window.history.replaceState(null, "", window.location.pathname);
    }
    const fragment = initialToken.current ?? "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(fragment)) { setLoading(false); return; }
    const controller = new AbortController();
    setToken(fragment);
    fetch("/api/customer-milestone-confirmation", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
      body: JSON.stringify({ token: fragment, action: "preview" }),
    }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load the milestone.");
      const value = data.milestone;
      if (!value || typeof value.title !== "string" || (value.plannedDate !== null && typeof value.plannedDate !== "string"))
        throw new Error("Invalid milestone response.");
      if (!controller.signal.aborted) setPreview(value);
    }).catch((failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Unable to load the milestone."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  const confirmMilestone = async () => {
    if (!token || busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/customer-milestone-confirmation", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, action: "confirm" }),
      });
      const data = await response.json();
      if (!response.ok || data.confirmed !== true) throw new Error(data.error || "Unable to confirm the milestone.");
      setConfirmed(true); setToken(""); initialToken.current = null;
    } catch (failure) { setError(`${failure instanceof Error ? failure.message : "Unable to confirm the milestone."} If the result is uncertain, contact the contractor separately.`); }
    finally { setBusy(false); }
  };

  return <main className="mx-auto max-w-xl px-4 py-10">
    <h1 className="text-2xl font-bold">Confirm a project milestone</h1>
    {loading && <p role="status" className="mt-4">Loading milestone...</p>}
    {error && <p role="alert" className="mt-4 text-red-700">{error}</p>}
    {confirmed ? <p role="status" className="mt-4">Your confirmation was recorded. No message was sent; contact the contractor separately if needed.</p>
      : preview ? <div className="mt-4 space-y-3">
        <p className="font-semibold">{preview.title}</p>
        {preview.plannedDate && <p>Planned date: {preview.plannedDate}</p>}
        <p className="text-sm text-slate-600">Confirm only if this matches the work you reviewed. This does not close the project, amend a contract or authorize payment. Anyone with the link can confirm; identity is not verified.</p>
        <button type="button" disabled={busy} onClick={confirmMilestone} className="rounded bg-rose-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? "Confirming..." : "Confirm milestone"}</button>
      </div> : !loading && !error && <p className="mt-4">Open the confirmation link supplied by your contractor. Reopening the link is required after reloading this page.</p>}
  </main>;
}
