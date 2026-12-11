"use client";

import { useEffect, useRef, useState } from "react";

type Preview = {
  project: { title: string; category: string };
  completionDate: string;
  contractorNotes: string;
};

export default function CustomerProjectCompletion() {
  const [token, setToken] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [responseStatus, setResponseStatus] = useState<"confirmed" | "changes_requested" | null>(null);
  const [customerNotes, setCustomerNotes] = useState("");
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
    fetch("/api/customer-project-completion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({ token: fragment, action: "preview" }),
    }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load the project.");
      if (!data.project || typeof data.project.title !== "string" || typeof data.project.category !== "string" ||
          typeof data.completionDate !== "string" || typeof data.contractorNotes !== "string")
        throw new Error("Invalid project response.");
      if (!controller.signal.aborted) setPreview(data as Preview);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Unable to load the project.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, []);

  const respond = async (action: "confirm" | "request_changes") => {
    if (!token || busy || (action === "request_changes" && !customerNotes.trim())) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/customer-project-completion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          action,
          ...(action === "request_changes" ? { customerNotes } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok || (action === "confirm" ? data.confirmed !== true : data.changesRequested !== true))
        throw new Error(data.error || "Unable to record your response.");
      setResponseStatus(action === "confirm" ? "confirmed" : "changes_requested");
      setToken("");
      initialToken.current = null;
    } catch (failure) {
      setError(`${failure instanceof Error ? failure.message : "Unable to record your response."} If the result is uncertain, contact the contractor separately.`);
    } finally {
      setBusy(false);
    }
  };

  return <main className="mx-auto max-w-xl px-4 py-10">
    <h1 className="text-2xl font-bold">Review project completion</h1>
    {loading && <p role="status" className="mt-4">Loading project details...</p>}
    {error && <p role="alert" className="mt-4 text-red-700">{error}</p>}
    {responseStatus === "confirmed" && <p role="status" className="mt-4">Your confirmation was recorded. No payment, review, property-history update or message was triggered.</p>}
    {responseStatus === "changes_requested" && <p role="status" className="mt-4">Your outstanding-work notes were recorded. No message was sent; contact the contractor separately if needed.</p>}
    {preview && !responseStatus && <section className="mt-4 space-y-3">
      <h2 className="text-lg font-semibold">{preview.project.title}</h2>
      <p>{preview.project.category}</p>
      <p>Contractor-reported completion date: {preview.completionDate.slice(0, 10)}</p>
      {preview.contractorNotes && <p className="whitespace-pre-wrap">{preview.contractorNotes}</p>}
      <p className="text-sm text-slate-600">Confirm only after reviewing the work. If anything remains unfinished or deficient, describe it below instead. Anyone with this link can respond; identity is not verified. This does not authorize payment or create a platform review.</p>
      <label className="block text-sm">Outstanding work or deficiencies
        <textarea
          maxLength={2000}
          value={customerNotes}
          onChange={(event) => setCustomerNotes(event.target.value)}
          className="mt-1 w-full rounded border p-2"
          rows={4}
        />
      </label>
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={() => void respond("confirm")} className="rounded bg-rose-700 px-4 py-2 font-semibold text-white disabled:opacity-50">
          {busy ? "Submitting..." : "Confirm completion"}
        </button>
        <button type="button" disabled={busy || !customerNotes.trim()} onClick={() => void respond("request_changes")} className="rounded border border-rose-700 px-4 py-2 font-semibold text-rose-700 disabled:opacity-50">
          Request remaining work
        </button>
      </div>
    </section>}
    {!loading && !error && !preview && !responseStatus && <p className="mt-4">Open the confirmation link supplied by your contractor. Reopening the link is required after reloading this page.</p>}
  </main>;
}
