"use client";

import { useCallback, useEffect, useState } from "react";

type Order = {
  id: string; title: string; scope: string; scheduleImpact: string; amountDeltaCents: number | null;
  status: string; requestedByRole: string; current: boolean; canRespond: boolean; canWithdraw: boolean;
  createdAt: string; respondedAt: string | null;
};

function amountLabel(amount: number | null): string {
  if (amount === null) return "Not specified";
  return `${amount > 0 ? "+" : ""}${new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(amount / 100)}`;
}

export default function JobChangeOrders({ jobId }: { jobId: string }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [canCreate, setCanCreate] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [scope, setScope] = useState("");
  const [scheduleImpact, setScheduleImpact] = useState("");
  const [amount, setAmount] = useState("");
  const url = `/api/jobs/${encodeURIComponent(jobId)}/change-orders`;

  const load = useCallback(async (next?: string) => {
    setBusy(true); setError("");
    try {
      const response = await fetch(next ? `${url}?cursor=${encodeURIComponent(next)}` : url);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load change orders.");
      setOrders((current) => next ? [...current, ...data.orders] : data.orders);
      setCursor(data.nextCursor); setCanCreate(data.canCreate); setLoaded(true);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not load change orders."); }
    finally { setBusy(false); }
  }, [url]);
  useEffect(() => { void load(); }, [load]);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    const raw = amount.trim();
    if (raw && !/^-?\d{1,8}(?:\.\d{1,2})?$/.test(raw)) { setError("Enter a signed CAD amount with at most two decimal places."); return; }
    const negative = raw.startsWith("-");
    const [whole, fraction = ""] = (negative ? raw.slice(1) : raw).split(".");
    const amountDeltaCents = raw ? (negative ? -1 : 1) * (Number(whole) * 100 + Number(fraction.padEnd(2, "0"))) : null;
    if (amountDeltaCents !== null && Math.abs(amountDeltaCents) > 2_147_483_647) { setError("Amount is too large."); return; }
    if (!confirm("Share this change request with the other participant? Review the scope, schedule and amount first.")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, scope, scheduleImpact, amountDeltaCents }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save change order.");
      setTitle(""); setScope(""); setScheduleImpact(""); setAmount("");
      await load();
    } catch (failure) { setError(`${failure instanceof Error ? failure.message : "Could not save change order."} Reload before retrying if the result is uncertain.`); }
    finally { setBusy(false); }
  };
  const respond = async (order: Order, action: "approve" | "reject" | "withdraw") => {
    if (!confirm(`${action === "approve" ? "Approve" : action === "reject" ? "Reject" : "Withdraw"} "${order.title}"? This records your response and does not change a contract or make a payment.`)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: order.id, action }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update change order.");
      await load();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not update change order."); }
    finally { setBusy(false); }
  };

  return <section aria-label="Change orders" className="mt-4 rounded-lg border border-gray-200 bg-white p-4">
    <h3 className="font-semibold">Change requests</h3>
    <p className="mt-1 text-sm text-gray-600">Requests are shared with the assigned participant; no message is sent automatically. Only the other participant may approve or reject. A recorded response does not amend a contract, change a quote, or make a payment. Job changes can require a new request.</p>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {error && <button type="button" disabled={busy} onClick={() => void load()} className="text-sm text-rose-700 underline">Reload</button>}
    {loaded && !orders.length && <p className="mt-2 text-sm">No change requests yet.</p>}
    <ul className="mt-3 space-y-3">{orders.map((order) => <li key={order.id} className="rounded border p-3 text-sm">
      <p className="font-semibold">{order.title}</p>
      <p>Requested by {order.requestedByRole} · {order.status}{!order.current && order.status === "pending" ? " · job changed; a new request is needed" : ""}</p>
      <p>Requested {new Date(order.createdAt).toLocaleString()}{order.respondedAt && ` · Responded ${new Date(order.respondedAt).toLocaleString()}`}</p>
      <p className="mt-1 whitespace-pre-wrap">{order.scope}</p>
      <p className="mt-1">Change in amount: {amountLabel(order.amountDeltaCents)}</p>
      <p>Schedule impact: {order.scheduleImpact || "Not specified"}</p>
      <div className="mt-2 flex flex-wrap gap-4">
        {order.canRespond && <><button type="button" disabled={busy} className="text-rose-700 underline" onClick={() => void respond(order, "approve")}>Approve</button>
          <button type="button" disabled={busy} className="text-rose-700 underline" onClick={() => void respond(order, "reject")}>Reject</button></>}
        {order.canWithdraw && <button type="button" disabled={busy} className="text-rose-700 underline" onClick={() => void respond(order, "withdraw")}>Withdraw</button>}
      </div>
    </li>)}</ul>
    {cursor && <button type="button" disabled={busy} className="mt-2 text-sm text-rose-700 underline" onClick={() => void load(cursor)}>Load more requests</button>}
    {loaded && canCreate && <form onSubmit={create} className="mt-4 space-y-3 border-t pt-4">
      <h4 className="text-sm font-semibold">Request a change</h4>
      <label className="block text-sm">Title<input required maxLength={120} className="mt-1 w-full rounded border p-2" value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="block text-sm">Proposed scope<textarea required maxLength={3000} className="mt-1 w-full rounded border p-2" value={scope} onChange={(event) => setScope(event.target.value)} /></label>
      <label className="block text-sm">Schedule impact (optional)<textarea maxLength={1000} className="mt-1 w-full rounded border p-2" value={scheduleImpact} onChange={(event) => setScheduleImpact(event.target.value)} /></label>
      <label className="block text-sm">Change in amount, CAD (optional; use minus for a reduction)<input inputMode="decimal" className="mt-1 block rounded border p-2" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <button type="submit" disabled={busy} className="rounded bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Send change request</button>
    </form>}
  </section>;
}
