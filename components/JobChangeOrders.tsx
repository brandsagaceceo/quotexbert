"use client";

import { useCallback, useEffect, useState } from "react";

type Order = {
  id: string; title: string; scope: string; scheduleImpact: string; amountDeltaCents: number | null;
  materialsDeltaCents?: number | null; labourDeltaCents?: number | null; timelineDeltaDays?: number | null;
  status: string; requestedByRole: string; current: boolean; canRespond: boolean; canWithdraw: boolean;
  createdAt: string; respondedAt: string | null;
  customerReviewLinkActive?: boolean; customerReviewExpiresAt?: string | null;
  canCreateCustomerReviewLink?: boolean; canRevokeCustomerReviewLink?: boolean;
};

function amountLabel(amount: number | null, signed = true): string {
  if (amount === null) return "Not specified";
  return `${signed && amount > 0 ? "+" : ""}${new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(amount / 100)}`;
}

function parseAmount(value: string, signed: boolean): number | null {
  const raw = value.trim();
  if (!raw) return null;
  const valid = signed ? /^-?\d{1,8}(?:\.\d{1,2})?$/.test(raw) : /^\d{1,8}(?:\.\d{1,2})?$/.test(raw);
  if (!valid) {
    throw new Error(signed ? "Enter a signed CAD amount with at most two decimal places." : "Enter a non-negative CAD estimate with at most two decimal places.");
  }
  const negative = raw.startsWith("-");
  const [whole, fraction = ""] = (negative ? raw.slice(1) : raw).split(".");
  const cents = (negative ? -1 : 1) * (Number(whole) * 100 + Number(fraction.padEnd(2, "0")));
  if (!Number.isSafeInteger(cents) || Math.abs(cents) > 2_147_483_647) throw new Error("Amount is too large.");
  return cents;
}

type Props = { jobId: string; privateProjectId?: never } | { privateProjectId: string; jobId?: never };

export default function JobChangeOrders(props: Props) {
  const privateProjectId = "privateProjectId" in props ? props.privateProjectId : undefined;
  const jobId = "jobId" in props ? props.jobId : undefined;
  const privateProject = typeof privateProjectId === "string";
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
  const [materials, setMaterials] = useState("");
  const [labour, setLabour] = useState("");
  const [timelineDays, setTimelineDays] = useState("");
  const [reviewLink, setReviewLink] = useState<{ orderId: string; url: string; expiresAt: string } | null>(null);
  const url = privateProject
    ? `/api/contractor/projects/${encodeURIComponent(privateProjectId)}/change-orders`
    : `/api/jobs/${encodeURIComponent(jobId ?? "")}/change-orders`;

  const load = useCallback(async (next?: string) => {
    setBusy(true); setError("");
    try {
      const response = await fetch(next ? `${url}?cursor=${encodeURIComponent(next)}` : url);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load change orders.");
      setOrders((current) => next ? [...current, ...data.orders] : data.orders);
      setReviewLink((link) => {
        if (!link) return null;
        const refreshed = data.orders.find((order: Order) => order.id === link.orderId);
        if (!refreshed) return next ? link : null;
        return refreshed.status === "pending" && refreshed.current && refreshed.customerReviewLinkActive ? link : null;
      });
      setCursor(data.nextCursor); setCanCreate(data.canCreate); setLoaded(true);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not load change orders."); }
    finally { setBusy(false); }
  }, [url]);
  useEffect(() => { void load(); }, [load]);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    let amountDeltaCents: number | null;
    let materialsDeltaCents: number | null = null;
    let labourDeltaCents: number | null = null;
    let timelineDeltaDays: number | null = null;
    try {
      amountDeltaCents = parseAmount(amount, true);
      if (privateProject) {
        materialsDeltaCents = parseAmount(materials, false);
        labourDeltaCents = parseAmount(labour, false);
        const rawDays = timelineDays.trim();
        if (rawDays && !/^-?\d{1,4}$/.test(rawDays)) throw new Error("Enter a whole number of timeline days.");
        timelineDeltaDays = rawDays ? Number(rawDays) : null;
        if (timelineDeltaDays !== null && Math.abs(timelineDeltaDays) > 3650) throw new Error("Timeline adjustment must be within 3,650 days.");
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Check the change-order amounts."); return; }
    const confirmation = privateProject
      ? "Save this private change request? A customer review link is not created or sent automatically."
      : "Share this change request with the other participant? Review the scope, schedule and amount first.";
    if (!confirm(confirmation)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title, scope, scheduleImpact, amountDeltaCents,
          ...(privateProject ? { materialsDeltaCents, labourDeltaCents, timelineDeltaDays } : {}),
        }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save change order.");
      setTitle(""); setScope(""); setScheduleImpact(""); setAmount(""); setMaterials(""); setLabour(""); setTimelineDays("");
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

  const manageReviewLink = async (order: Order, revoke: boolean) => {
    const linkUrl = `${url}/${encodeURIComponent(order.id)}/review-link`;
    if (revoke && !confirm("Revoke this customer review link? Anyone who has it will no longer be able to respond.")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(linkUrl, { method: revoke ? "DELETE" : "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update the customer review link.");
      if (revoke) setReviewLink(null);
      else {
        if (typeof data.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(data.token) || typeof data.expiresAt !== "string")
          throw new Error("Invalid customer review link response.");
        const shareUrl = new URL("/customer-project-change-order", window.location.origin);
        shareUrl.hash = data.token;
        setReviewLink({ orderId: order.id, url: shareUrl.toString(), expiresAt: data.expiresAt });
      }
      await load();
    } catch (failure) {
      setError(`${failure instanceof Error ? failure.message : "Could not update the customer review link."} Reload before retrying if the result is uncertain.`);
    } finally { setBusy(false); }
  };

  return <section aria-label="Change orders" className="mt-4 rounded-lg border border-gray-200 bg-white p-4">
    <h3 className="font-semibold">Change requests</h3>
    <p className="mt-1 text-sm text-gray-600">{privateProject
      ? "Manual change tracking is free and uses no AI credits. Customer review links are optional, expire after 24 hours, and must be copied and sent manually. Approval does not amend a contract or record a payment."
      : "Requests are shared with the assigned participant; no message is sent automatically. Only the other participant may approve or reject. A recorded response does not amend a contract, change a quote, or make a payment. Job changes can require a new request."}</p>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {error && <button type="button" disabled={busy} onClick={() => void load()} className="text-sm text-rose-700 underline">Reload</button>}
    {loaded && !orders.length && <p className="mt-2 text-sm">No change requests yet.</p>}
    <ul className="mt-3 space-y-3">{orders.map((order) => <li key={order.id} className="rounded border p-3 text-sm">
      <p className="font-semibold">{order.title}</p>
      <p>Requested by {order.requestedByRole} · {order.status}{!order.current && order.status === "pending"
        ? privateProject ? " · project or customer changed; a new request is needed" : " · job changed; a new request is needed" : ""}</p>
      <p>Requested {new Date(order.createdAt).toLocaleString()}{order.respondedAt && ` · Responded ${new Date(order.respondedAt).toLocaleString()}`}</p>
      <p className="mt-1 whitespace-pre-wrap">{order.scope}</p>
      <p className="mt-1">Change in amount: {amountLabel(order.amountDeltaCents)}</p>
      <p>Schedule impact: {order.scheduleImpact || "Not specified"}</p>
      {privateProject && <>
        <p>Additional materials estimate: {amountLabel(order.materialsDeltaCents ?? null, false)}</p>
        <p>Additional labour estimate: {amountLabel(order.labourDeltaCents ?? null, false)}</p>
        <p>Timeline adjustment: {order.timelineDeltaDays === null || order.timelineDeltaDays === undefined
          ? "Not specified" : `${order.timelineDeltaDays > 0 ? "+" : ""}${order.timelineDeltaDays} days`}</p>
        {order.canCreateCustomerReviewLink && <button type="button" disabled={busy} className="mt-2 text-rose-700 underline" onClick={() => void manageReviewLink(order, false)}>Create customer review link</button>}
        {order.canRevokeCustomerReviewLink && <div className="mt-2">
          <p>Customer review link active until {order.customerReviewExpiresAt ? new Date(order.customerReviewExpiresAt).toLocaleString() : "expiry unavailable"}. If the link is lost, revoke it and create a replacement.</p>
          <button type="button" disabled={busy} className="text-rose-700 underline" onClick={() => void manageReviewLink(order, true)}>Revoke customer review link</button>
        </div>}
        {order.status === "pending" && order.current && reviewLink?.orderId === order.id && <div className="mt-2 rounded bg-amber-50 p-2">
          <p className="font-semibold">Copy and send this link manually. It expires {new Date(reviewLink.expiresAt).toLocaleString()}.</p>
          <label className="mt-1 block text-xs">Customer review link<input readOnly value={reviewLink.url} className="mt-1 w-full rounded border p-2" onFocus={(event) => event.currentTarget.select()} /></label>
        </div>}
      </>}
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
      {privateProject && <>
        <label className="block text-sm">Additional materials estimate, CAD (optional)<input inputMode="decimal" className="mt-1 block rounded border p-2" value={materials} onChange={(event) => setMaterials(event.target.value)} /></label>
        <label className="block text-sm">Additional labour estimate, CAD (optional)<input inputMode="decimal" className="mt-1 block rounded border p-2" value={labour} onChange={(event) => setLabour(event.target.value)} /></label>
        <label className="block text-sm">Timeline adjustment in days (optional; positive adds days, negative removes days)<input inputMode="numeric" className="mt-1 block rounded border p-2" value={timelineDays} onChange={(event) => setTimelineDays(event.target.value)} /></label>
      </>}
      <button type="submit" disabled={busy} className="rounded bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Send change request</button>
    </form>}
  </section>;
}
