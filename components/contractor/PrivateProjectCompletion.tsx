"use client";

import { useCallback, useEffect, useState } from "react";

type Completion = {
  id: string;
  status: "pending" | "confirmed" | "changes_requested" | "withdrawn";
  completionDate: string;
  contractorNotes: string;
  customerNotes: string | null;
  createdAt: string;
  respondedAt: string | null;
  confirmedAt: string | null;
  current: boolean;
  linkActive: boolean;
  canIssueLink: boolean;
  canWithdraw: boolean;
  linkExpiresAt: string | null;
};

const today = () => {
  const date = new Date();
  const part = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}`;
};

export default function PrivateProjectCompletion({ projectId }: { projectId: string }) {
  const [completions, setCompletions] = useState<Completion[]>([]);
  const [canCreate, setCanCreate] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [completionDate, setCompletionDate] = useState(today);
  const [contractorNotes, setContractorNotes] = useState("");
  const [confirmationLink, setConfirmationLink] = useState("");
  const [error, setError] = useState("");
  const url = `/api/contractor/projects/${encodeURIComponent(projectId)}/completion-confirmations`;

  const load = useCallback(async (cursor?: string) => {
    setHistoryLoading(true);
    setError("");
    try {
      const response = await fetch(cursor ? `${url}?cursor=${encodeURIComponent(cursor)}` : url, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load completion history.");
      if (!Array.isArray(data.completions) || typeof data.canCreate !== "boolean")
        throw new Error("Invalid completion history response.");
      setCompletions((current) => cursor ? [...current, ...data.completions] : data.completions);
      setNextCursor(typeof data.nextCursor === "string" ? data.nextCursor : null);
      if (!cursor) setCanCreate(data.canCreate);
      setLoaded(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to load completion history.");
    } finally {
      setHistoryLoading(false);
    }
  }, [url]);

  useEffect(() => { void load(); }, [load]);

  const showLink = (token: unknown) => {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new Error("The confirmation link response was invalid.");
    setConfirmationLink(`${window.location.origin}/customer-project-completion#${token}`);
  };

  const requestCompletion = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(""); setConfirmationLink("");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ completionDate, contractorNotes }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to create the completion request.");
      showLink(data.token);
      setContractorNotes("");
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to create the completion request.");
    } finally { setBusy(false); }
  };

  const issueLink = async (completionId: string) => {
    setBusy(true); setError(""); setConfirmationLink("");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ completionId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to create a fresh confirmation link.");
      showLink(data.token);
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to create a fresh confirmation link.");
    } finally { setBusy(false); }
  };

  const withdraw = async (completionId: string) => {
    if (!window.confirm("Withdraw this request and revoke its customer confirmation link? The request will remain in the project history.")) return;
    setBusy(true); setError(""); setConfirmationLink("");
    try {
      const response = await fetch(url, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ completionId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to withdraw the request.");
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to withdraw the request.");
    } finally { setBusy(false); }
  };

  return <section className="mt-4 border-t pt-4" aria-label="Private project completion history">
    <h4 className="font-semibold">Project completion history</h4>
    <p className="mt-1 text-sm text-slate-600">Request confirmation after the work is finished. Share links manually; no message is sent. Anyone with a link can respond, and identity is not verified. Confirmation does not trigger payment, AI use or a review.</p>
    {confirmationLink && <div className="mt-3 rounded border p-3 text-sm">
      <p>Copy and share this one-use link manually. It expires in 24 hours or when the project/customer changes. The link can confirm completion or record outstanding work.</p>
      <label className="mt-2 block">Customer confirmation link
        <input readOnly value={confirmationLink} onFocus={(event) => event.currentTarget.select()} className="mt-1 w-full rounded border p-2" />
      </label>
    </div>}
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {error && !loaded && <button type="button" disabled={historyLoading} onClick={() => void load()} className="mt-2 text-sm font-semibold text-rose-700 underline disabled:opacity-50">Retry</button>}
    {!loaded && historyLoading && <p role="status" className="mt-2 text-sm text-slate-600">Loading completion history...</p>}
    {loaded && completions.length === 0 && <p className="mt-2 text-sm text-slate-600">No completion requests yet.</p>}
    {loaded && completions.length > 0 && <ol className="mt-3 space-y-3">
      {completions.map((entry) => <li key={entry.id} className="rounded border p-3 text-sm">
        <p className="font-semibold">{entry.completionDate.slice(0, 10)} · {entry.status.replace("_", " ")}</p>
        <p className="mt-1 text-slate-600">Requested {new Date(entry.createdAt).toLocaleString()}{entry.respondedAt ? ` · Responded ${new Date(entry.respondedAt).toLocaleString()}` : ""}</p>
        {entry.contractorNotes && <p className="mt-1 whitespace-pre-wrap">Contractor notes: {entry.contractorNotes}</p>}
        {entry.customerNotes && <p className="mt-1 whitespace-pre-wrap">Outstanding work: {entry.customerNotes}</p>}
        {entry.confirmedAt && <p className="mt-1 text-green-700">Customer confirmed {new Date(entry.confirmedAt).toLocaleString()}.</p>}
        {entry.linkActive && <p className="mt-1 text-slate-600">A customer link is active until {entry.linkExpiresAt ? new Date(entry.linkExpiresAt).toLocaleString() : "its expiry"}.</p>}
        {entry.status === "pending" && !entry.current && <p className="mt-1 text-amber-800">This request is no longer current because the project or customer details changed.</p>}
        {entry.canIssueLink && <button type="button" disabled={busy} onClick={() => void issueLink(entry.id)} className="mr-3 mt-2 font-semibold text-rose-700 underline disabled:opacity-50">Create or replace link</button>}
        {entry.canWithdraw && <button type="button" disabled={busy} onClick={() => void withdraw(entry.id)} className="mt-2 font-semibold text-rose-700 underline disabled:opacity-50">Withdraw request and revoke link</button>}
      </li>)}
    </ol>}
    {nextCursor && <button type="button" disabled={busy || historyLoading} onClick={() => void load(nextCursor)} className="mt-3 text-sm font-semibold text-rose-700 underline disabled:opacity-50">{historyLoading ? "Loading..." : "Load older completion history"}</button>}
    {loaded && canCreate && <form onSubmit={requestCompletion} className="mt-4 space-y-3">
      <h5 className="text-sm font-semibold">Request completion confirmation</h5>
      <label className="block text-sm">Completed-on date
        <input required type="date" max={today()} value={completionDate} onChange={(event) => setCompletionDate(event.target.value)} className="mt-1 block rounded border p-2" />
      </label>
      <label className="block text-sm">Completion notes (optional)
        <textarea maxLength={2000} value={contractorNotes} onChange={(event) => setContractorNotes(event.target.value)} className="mt-1 w-full rounded border p-2" rows={3} />
      </label>
      <button type="submit" disabled={busy} className="rounded bg-rose-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Working..." : "Create request and link"}</button>
    </form>}
  </section>;
}
