"use client";

import { useRef, useState } from "react";

interface AdjustmentEntry {
  id: string;
  source: string;
  creditsDelta: number;
  note: string | null;
  metadata: { adminId?: string; requestId?: string } | null;
  createdAt: string;
}

interface CreditAccount {
  contractor: { id: string; email: string; name: string | null; isActive: boolean };
  lead: { balanceCredits: number; entries: AdjustmentEntry[] };
  ai: { balanceCredits: number; entries: AdjustmentEntry[] };
  universal: { leadBalanceCredits: number; aiBalanceCredits: number } | null;
  leadEnabled: boolean;
  aiEnabled: boolean;
}

interface PendingAdjustment {
  contractorId: string;
  creditType: "lead" | "ai";
  creditsDelta: number;
  source: string;
  reason: string;
  requestId: string;
}

export default function CreditAdjustments({ enabled }: { enabled: boolean }) {
  const [contractorId, setContractorId] = useState("");
  const [account, setAccount] = useState<CreditAccount | null>(null);
  const [creditType, setCreditType] = useState<"lead" | "ai">("lead");
  const [direction, setDirection] = useState<"add" | "remove">("add");
  const [source, setSource] = useState("administrative");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<PendingAdjustment | null>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadAccount(id: string) {
    setError("");
    try {
      const response = await fetch(`/api/admin/credit-adjustments?${new URLSearchParams({ contractorId: id })}`, {
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load credits.");
      setAccount(data);
    } catch (loadError) {
      setAccount(null);
      setError(loadError instanceof Error ? loadError.message : "Unable to load credits.");
    }
  }

  async function submitAdjustment(adjustment: PendingAdjustment) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/credit-adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(adjustment),
      });
      const data = await response.json();
      if (!response.ok) {
        if (["ADMIN_REQUIRED", "FEATURE_DISABLED", "VALIDATION_FAILED", "CONTRACTOR_UNAVAILABLE",
          "INSUFFICIENT_CREDITS", "REQUEST_ID_CONFLICT"].includes(data.code)) {
          setPending(null);
        }
        throw new Error(data.error || "Unable to apply adjustment.");
      }
      setPending(null);
      setAmount("");
      setReason("");
      setMessage(data.status === "already_applied" ? "This adjustment was already recorded." : "Adjustment recorded.");
      await loadAccount(adjustment.contractorId);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to apply adjustment.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function startAdjustment(event: React.FormEvent) {
    event.preventDefault();
    if (!account || pending || inFlight.current) return;
    const credits = Number(amount);
    if (!Number.isSafeInteger(credits) || credits <= 0 || credits > 2_147_483_647 || !reason.trim()) {
      setError("Enter a positive whole credit amount and a reason.");
      return;
    }
    const adjustment: PendingAdjustment = {
      contractorId: account.contractor.id,
      creditType,
      creditsDelta: direction === "add" ? credits : -credits,
      source: direction === "add" ? "administrative" : source,
      reason: reason.trim(),
      requestId: crypto.randomUUID(),
    };
    if (!window.confirm(`${direction === "add" ? "Add" : "Remove"} ${credits} ${creditType} credits for ${account.contractor.email}?\nSource: ${adjustment.source}\nReason: ${adjustment.reason}`)) return;
    setPending(adjustment);
    void submitAdjustment(adjustment);
  }

  return (
    <section className="rounded-xl border border-rose-100 bg-white p-6 shadow-sm" id="credits">
      <h2 className="text-xl font-semibold text-slate-900">Credit balances and adjustments</h2>
      <p className="mt-2 text-sm text-slate-600">
        Lead and AI credits remain separate. Adjustments affect the dedicated wallet only, never the purchased universal allocation.
        Reasons appear in the contractor&apos;s transaction history.
      </p>
      {!enabled ? (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Administrative adjustments are disabled or database readiness is not confirmed.</p>
      ) : (
        <>
          <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(event) => {
            event.preventDefault();
            if (!pending) void loadAccount(contractorId.trim());
          }}>
            <label className="text-sm font-medium text-slate-700">
              Contractor database ID
              <input required value={contractorId} onChange={(event) => setContractorId(event.target.value)} disabled={!!pending}
                className="mt-1 block w-72 max-w-full rounded-lg border border-slate-300 px-3 py-2" />
            </label>
            <button disabled={!!pending} className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Load balances</button>
          </form>
          {account && (
            <div className="mt-5 space-y-4">
              <p className="text-sm text-slate-700"><strong>{account.contractor.name || account.contractor.email}</strong> · {account.contractor.email}{!account.contractor.isActive && " · inactive"}</p>
              <div className="grid gap-3 text-sm sm:grid-cols-2">
                <p className="rounded-lg bg-slate-50 p-3">Lead wallet: <strong>{account.lead.balanceCredits.toLocaleString()} credits</strong></p>
                <p className="rounded-lg bg-slate-50 p-3">AI wallet: <strong>{account.ai.balanceCredits.toLocaleString()} credits</strong></p>
                {account.universal && <>
                  <p className="rounded-lg bg-slate-50 p-3">Purchased lead allocation: <strong>{account.universal.leadBalanceCredits.toLocaleString()} credits</strong></p>
                  <p className="rounded-lg bg-slate-50 p-3">Purchased AI allocation: <strong>{account.universal.aiBalanceCredits.toLocaleString()} credits</strong></p>
                </>}
              </div>
              <form onSubmit={startAdjustment} className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium">Credit type
                  <select value={creditType} onChange={(event) => setCreditType(event.target.value === "ai" ? "ai" : "lead")} disabled={!!pending} className="mt-1 block w-full rounded-lg border border-slate-300 p-2">
                    <option value="lead">Lead</option><option value="ai">AI</option>
                  </select>
                </label>
                <label className="text-sm font-medium">Action
                  <select value={direction} onChange={(event) => setDirection(event.target.value === "remove" ? "remove" : "add")} disabled={!!pending} className="mt-1 block w-full rounded-lg border border-slate-300 p-2">
                    <option value="add">Add credits</option><option value="remove">Remove credits</option>
                  </select>
                </label>
                {direction === "remove" && <label className="text-sm font-medium">Source to remove from
                  <select value={source} onChange={(event) => setSource(event.target.value)} disabled={!!pending} className="mt-1 block w-full rounded-lg border border-slate-300 p-2">
                    <option value="administrative">Administrative</option><option value="legacy">Legacy</option><option value="subscription">Subscription</option><option value="trial">Trial</option>
                  </select>
                </label>}
                <label className="text-sm font-medium">Whole credits
                  <input type="number" min="1" step="1" required value={amount} onChange={(event) => setAmount(event.target.value)} disabled={!!pending} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" />
                </label>
                <label className="text-sm font-medium sm:col-span-2">Reason (visible to contractor)
                  <textarea required maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} disabled={!!pending} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" rows={2} />
                </label>
                <button disabled={busy || !!pending || !account.contractor.isActive || (creditType === "lead" ? !account.leadEnabled : !account.aiEnabled)}
                  className="w-fit rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  Confirm adjustment
                </button>
              </form>
              {pending && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                The result is uncertain. Retry the same request; check history before starting another adjustment.
                Request ID: <span className="break-all font-mono">{pending.requestId}</span>.
                <button type="button" disabled={busy} onClick={() => void submitAdjustment(pending)} className="ml-3 font-semibold underline disabled:opacity-50">Retry same request</button>
              </div>}
              <h3 className="font-semibold text-slate-900">Recent administrative adjustments</h3>
              {(["lead", "ai"] as const).map((type) => (
                <div key={type}>
                  <h4 className="text-sm font-semibold uppercase text-slate-600">{type}</h4>
                  {account[type].entries.length === 0 ? <p className="text-sm text-slate-500">No recent adjustments.</p> :
                    <ul className="space-y-2 text-sm">{account[type].entries.map((entry) => (
                      <li key={entry.id} className="rounded-lg border border-slate-100 p-3">
                        {entry.creditsDelta > 0 ? "+" : ""}{entry.creditsDelta} · {entry.source} · {new Date(entry.createdAt).toLocaleString()}
                        <br />Reason: {entry.note} · Admin ID: {entry.metadata?.adminId || "Unavailable"}
                        <br />Request ID: {entry.metadata?.requestId || "Unavailable"}
                      </li>
                    ))}</ul>}
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="mt-4 text-sm text-green-700">{message}</p>}
    </section>
  );
}
