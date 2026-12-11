"use client";

import { useEffect, useRef, useState } from "react";

type ReviewOrder = {
  title: string;
  scope: string;
  scheduleImpact: string;
  amountDeltaCents: number | null;
  materialsDeltaCents: number | null;
  labourDeltaCents: number | null;
  timelineDeltaDays: number | null;
};

function amountLabel(amount: number | null, signed = true): string {
  if (amount === null) return "Not specified";
  return `${signed && amount > 0 ? "+" : ""}${new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(amount / 100)}`;
}

export default function CustomerProjectChangeOrderReview() {
  const [token, setToken] = useState("");
  const [order, setOrder] = useState<ReviewOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState("");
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
    fetch("/api/customer-project-change-order", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
      body: JSON.stringify({ token: fragment, action: "preview" }),
    }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load the change request.");
      const value = data.order;
      if (!value || typeof value.title !== "string" || typeof value.scope !== "string" ||
          typeof value.scheduleImpact !== "string" ||
          ![value.amountDeltaCents, value.materialsDeltaCents, value.labourDeltaCents].every((item) => item === null || Number.isSafeInteger(item)) ||
          (value.timelineDeltaDays !== null && !Number.isInteger(value.timelineDeltaDays))) {
        throw new Error("Invalid change request response.");
      }
      if (!controller.signal.aborted) setOrder(value);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Unable to load the change request.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  const respond = async (action: "approve" | "reject") => {
    if (!token || busy) return;
    if (!window.confirm(`${action === "approve" ? "Approve" : "Reject"} this change request? This records your response only; it does not amend a signed contract, make a payment or confirm revenue.`)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/customer-project-change-order", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, action }),
      });
      const data = await response.json();
      if (!response.ok || data.success !== true) throw new Error(data.error || "Unable to record your decision.");
      setDecision(action); setToken(""); initialToken.current = null;
    } catch (failure) {
      setError(`${failure instanceof Error ? failure.message : "Unable to record your decision."} Contact the contractor separately if the result is uncertain.`);
    } finally { setBusy(false); }
  };

  return <main className="mx-auto max-w-xl px-4 py-10">
    <h1 className="text-2xl font-bold">Review a project change request</h1>
    {loading && <p role="status" className="mt-4">Loading change request...</p>}
    {error && <p role="alert" className="mt-4 text-red-700">{error}</p>}
    {decision ? <p role="status" className="mt-4">Your {decision} decision was recorded. No message was sent; contact the contractor separately if needed.</p>
      : order ? <div className="mt-4 space-y-3">
        <p className="font-semibold">{order.title}</p>
        <p className="whitespace-pre-wrap">{order.scope}</p>
        <dl className="space-y-1 text-sm">
          <div><dt className="inline font-semibold">Project price adjustment: </dt><dd className="inline">{amountLabel(order.amountDeltaCents)}</dd></div>
          <div><dt className="inline font-semibold">Additional materials estimate: </dt><dd className="inline">{amountLabel(order.materialsDeltaCents, false)}</dd></div>
          <div><dt className="inline font-semibold">Additional labour estimate: </dt><dd className="inline">{amountLabel(order.labourDeltaCents, false)}</dd></div>
          <div><dt className="inline font-semibold">Timeline adjustment: </dt><dd className="inline">{order.timelineDeltaDays === null ? "Not specified" : `${order.timelineDeltaDays > 0 ? "+" : ""}${order.timelineDeltaDays} days`}</dd></div>
          <div><dt className="inline font-semibold">Schedule details: </dt><dd className="inline">{order.scheduleImpact || "Not specified"}</dd></div>
        </dl>
        <p className="text-sm text-slate-600">Materials and labour amounts are estimates. Approval records your response only; it does not amend a signed contract, change the existing quote, make a payment or confirm revenue. Anyone with this link can respond; identity is not verified.</p>
        <div className="flex flex-wrap gap-4">
          <button type="button" disabled={busy} onClick={() => void respond("approve")} className="rounded bg-rose-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? "Recording..." : "Approve change request"}</button>
          <button type="button" disabled={busy} onClick={() => void respond("reject")} className="rounded border px-4 py-2 font-semibold disabled:opacity-50">Reject change request</button>
        </div>
      </div> : !loading && !error && <p className="mt-4">Open the review link supplied by your contractor. Reopening the link is required after reloading this page.</p>}
  </main>;
}
