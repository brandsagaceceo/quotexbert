"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FINANCIAL_CATEGORIES, type FinancialBasis, type FinancialCategory } from "@/lib/contractor-finances/policy";
import { useAuth } from "@/lib/hooks/useAuth";
import { ReceiptTextSuggestions } from "@/components/contractor/ReceiptTextSuggestions";
import { PreliminaryLaborCalculator } from "@/components/contractor/PreliminaryLaborCalculator";

type Entry = {
  id: string; basis: FinancialBasis; category: FinancialCategory; amountCents: number; description: string; occurredOn: string;
  merchant: string | null; subtotalCents: number | null; taxCents: number | null; hasReceipt: boolean;
};
type PlanningQuote = { id: string; title: string; status: string; version: number; totalCost: number };
type Result = {
  job: { title: string }; entries: Entry[]; totals: Array<{ basis: FinancialBasis; category: FinancialCategory; amountCents: number }>; hasMore: boolean;
  quotes: PlanningQuote[]; hasMoreQuotes: boolean;
  receiptUploadsEnabled: boolean;
  receiptRemovalEnabled?: boolean;
  receiptAiEnabled?: boolean;
  receiptAiRecoveryEnabled?: boolean;
  approvedPriceAdjustmentCents?: number;
  unpricedApprovedChangeOrders?: number;
};
type Form = { basis: FinancialBasis; category: FinancialCategory; amount: string; description: string; occurredOn: string; merchant: string; subtotal: string; tax: string };
const emptyForm = (): Form => ({ basis: "actual", category: "materials", amount: "", description: "", occurredOn: "", merchant: "", subtotal: "", tax: "" });
const labels: Record<FinancialCategory, string> = { revenue: "Revenue received", materials: "Materials", labour: "Labour", subcontractors: "Subcontractors", other: "Other expense" };
const money = (cents: number) => new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(cents / 100);
const optionalAmount = (value: string): number | null => {
  if (!value) return null;
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) throw new Error("Enter valid receipt amounts with at most two decimal places.");
  const [whole = "0", fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
};

function ReceiptUpload({ url, onUploaded }: { url: string; onUploaded: () => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const upload = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!file || busy) return;
    if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
      setError("Choose a JPEG, PNG or WebP photo up to 5 MB."); return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save the receipt.");
      setFile(null);
      setNotice("Receipt saved privately.");
      try { await onUploaded(); }
      catch { setError("Receipt was saved, but the list could not be refreshed. Reload the page."); }
    } catch (cause) {
      setError(`${cause instanceof Error ? cause.message : "Unable to save the receipt."} Reload before retrying if the result is uncertain.`);
    } finally { setBusy(false); }
  };
  return <form onSubmit={upload} className="mt-2 space-y-2">
    <label className="block text-sm">Receipt photo
      <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="block w-full text-sm" />
    </label>
    <button disabled={!file || busy} className="rounded bg-slate-700 px-3 py-1 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Uploading..." : "Attach receipt"}</button>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="text-sm text-green-700">{notice}</p>}
  </form>;
}

export default function ContractorFinances({ id, isPrivateProject = false }: { id: string; isPrivateProject?: boolean }) {
  const { authUser, isSignedIn, authLoading } = useAuth();
  const router = useRouter();
  const [result, setResult] = useState<Result | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [editing, setEditing] = useState<string | null>(null);
  const [selectedQuoteId, setSelectedQuoteId] = useState("");
  const [savedQuote, setSavedQuote] = useState<PlanningQuote | null>(null);
  const [privateQuoteInput, setPrivateQuoteInput] = useState("");
  const [savedPrivateQuoteCents, setSavedPrivateQuoteCents] = useState<number | null>(null);
  const [quoteSelectionEnabled, setQuoteSelectionEnabled] = useState(false);
  const [savingQuote, setSavingQuote] = useState(false);
  const [loadingQuote, setLoadingQuote] = useState(true);
  const [quoteError, setQuoteError] = useState("");
  const [quoteNotice, setQuoteNotice] = useState("");
  const [dirty, setDirty] = useState(false);
  const [receiptScanRevision, setReceiptScanRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const base = `/api/contractor/${isPrivateProject ? "projects" : "jobs"}/${encodeURIComponent(id)}/finances`;

  const load = async (signal?: AbortSignal) => {
    const response = await fetch(base, { cache: "no-store", signal: signal ?? null });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load job finances.");
    if (!data.job || typeof data.job.title !== "string" || !Array.isArray(data.entries) || !Array.isArray(data.totals) || !Array.isArray(data.quotes)) throw new Error("Invalid job finances response.");
    if (isPrivateProject && data.quotedValueCents !== null &&
      (!Number.isInteger(data.quotedValueCents) || data.quotedValueCents < 0 || data.quotedValueCents > 1_000_000_000)) throw new Error("Invalid quoted value response.");
    if (isPrivateProject && (!Number.isSafeInteger(data.approvedPriceAdjustmentCents) ||
      !Number.isInteger(data.unpricedApprovedChangeOrders) || data.unpricedApprovedChangeOrders < 0))
      throw new Error("Invalid approved change-order value response.");
    if (isPrivateProject && signal && !signal.aborted) {
      setSavedPrivateQuoteCents(data.quotedValueCents);
      setPrivateQuoteInput(data.quotedValueCents === null ? "" : (data.quotedValueCents / 100).toFixed(2));
    }
    if (!signal?.aborted) setResult(data);
  };
  useEffect(() => {
    if (authLoading) return;
    if (!isSignedIn) { router.push("/sign-in"); return; }
    if (authUser?.role !== "contractor") { router.push("/"); return; }
    const controller = new AbortController();
    setResult(null); setLoading(true); setError(""); setEditing(null); setForm(emptyForm()); setDirty(false); setSelectedQuoteId(""); setSavedQuote(null); setPrivateQuoteInput(""); setSavedPrivateQuoteCents(null); setQuoteSelectionEnabled(false); setLoadingQuote(true); setQuoteError(""); setQuoteNotice("");
    load(controller.signal)
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load job finances."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    if (isPrivateProject) {
      setLoadingQuote(false);
    } else {
    fetch(`${base}/quote`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.status === 503) return;
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load the planning quote.");
        const quote = data.quote;
        if (quote !== null && (!quote || typeof quote.id !== "string" || typeof quote.title !== "string" ||
          typeof quote.status !== "string" || typeof quote.version !== "number" || typeof quote.totalCost !== "number")) {
          throw new Error("Invalid planning quote response.");
        }
        if (!controller.signal.aborted) { setSavedQuote(quote); setSelectedQuoteId(quote?.id ?? ""); setQuoteSelectionEnabled(true); }
      })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setQuoteError(cause instanceof Error ? cause.message : "Unable to load the planning quote."); })
      .finally(() => { if (!controller.signal.aborted) setLoadingQuote(false); });
    }
    return () => controller.abort();
  }, [authLoading, isSignedIn, authUser?.role, authUser?.id, id, isPrivateProject, router]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(form.amount)) { setError("Enter a valid amount with at most two decimal places."); return; }
    let amountCents: number | null;
    let subtotalCents: number | null;
    let taxCents: number | null;
    try {
      amountCents = optionalAmount(form.amount);
      const expense = form.basis === "actual" && form.category !== "revenue";
      subtotalCents = expense ? optionalAmount(form.subtotal) : null;
      taxCents = expense ? optionalAmount(form.tax) : null;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Invalid receipt amounts."); return; }
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch(editing ? `${base}/${encodeURIComponent(editing)}` : base, {
        method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          basis: form.basis, category: form.category, amountCents, description: form.description, occurredOn: form.occurredOn,
          merchant: form.basis === "actual" && form.category !== "revenue" ? form.merchant : "", subtotalCents, taxCents,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save the entry.");
      setEditing(null); setForm(emptyForm()); setDirty(false); setReceiptScanRevision((current) => current + 1); setNotice("Entry saved.");
      try { await load(); } catch { setResult(null); setError("Entry saved, but the list could not be refreshed. Reload the page."); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save the entry."); }
    finally { setSaving(false); }
  };
  const savePlanningQuote = async () => {
    if (savingQuote) return;
    setSavingQuote(true); setQuoteError(""); setQuoteNotice("");
    try {
      const response = await fetch(`${base}/quote`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quoteId: selectedQuoteId || null }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save the planning quote.");
      const quote = result?.quotes.find((item) => item.id === selectedQuoteId) ?? (savedQuote?.id === selectedQuoteId ? savedQuote : null);
      setSavedQuote(quote); setQuoteNotice("Planning quote saved. A quote is not received revenue.");
    } catch (cause) { setQuoteError(`${cause instanceof Error ? cause.message : "Unable to save the planning quote."} Reload before retrying if the result is uncertain.`); }
    finally { setSavingQuote(false); }
  };
  const savePrivateQuote = async () => {
    if (savingQuote) return;
    let value: number | null;
    try {
      value = optionalAmount(privateQuoteInput);
      if (value !== null && value > 1_000_000_000) throw new Error("Quoted value cannot exceed $10,000,000.");
    } catch (cause) { setQuoteError(cause instanceof Error ? cause.message : "Invalid quoted value."); return; }
    setSavingQuote(true); setQuoteError(""); setQuoteNotice("");
    try {
      const response = await fetch(`${base}/quote`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quotedValueCents: value }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save the quoted value.");
      setSavedPrivateQuoteCents(value); setQuoteNotice("Quoted value saved for planning. It is not received revenue.");
    } catch (cause) { setQuoteError(`${cause instanceof Error ? cause.message : "Unable to save the quoted value."} Reload before retrying if the result is uncertain.`); }
    finally { setSavingQuote(false); }
  };
  const deleteEntry = async (entry: Entry) => {
    if (saving || entry.hasReceipt) return;
    const message = editing === entry.id && dirty
      ? "Delete this entry and discard its unsaved changes? This cannot be undone."
      : "Delete this entry? This cannot be undone.";
    if (!window.confirm(message)) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch(`${base}/${encodeURIComponent(entry.id)}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to delete the entry.");
      if (editing === entry.id) { setEditing(null); setForm(emptyForm()); setDirty(false); }
      setNotice("Entry deleted.");
      try { await load(); } catch { setResult(null); setError("Entry deleted, but the list could not be refreshed. Reload the page."); }
    } catch (cause) { setError(`${cause instanceof Error ? cause.message : "Unable to delete the entry."} Reload before retrying if the result is uncertain.`); }
    finally { setSaving(false); }
  };
  const removeReceipt = async (entry: Entry) => {
    if (saving || !result?.receiptRemovalEnabled) return;
    if (!window.confirm("Remove this receipt from the expense? The photo will be queued for storage cleanup, which is not immediate or guaranteed. The expense and its other details remain.")) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch(`${base}/${encodeURIComponent(entry.id)}/receipt`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to remove the receipt.");
      setNotice("Receipt removed from the expense and queued for storage cleanup. Physical deletion is not immediate or guaranteed.");
      try { await load(); } catch { setResult(null); setError("Receipt was removed, but the list could not be refreshed. Reload the page."); }
    } catch (cause) {
      setError(`${cause instanceof Error ? cause.message : "Unable to remove the receipt."} Reload before retrying if the result is uncertain.`);
    } finally { setSaving(false); }
  };
  const totals = result?.totals ?? [];
  const actual = totals.filter((item) => item.basis === "actual");
  const estimated = totals.filter((item) => item.basis === "estimated");
  const revenue = actual.find((item) => item.category === "revenue")?.amountCents ?? 0;
  const expenses = actual.filter((item) => item.category !== "revenue").reduce((sum, item) => sum + item.amountCents, 0);
  const estimatedCosts = estimated.reduce((sum, item) => sum + item.amountCents, 0);
  const planningQuotes = savedQuote && !result?.quotes.some((quote) => quote.id === savedQuote.id)
    ? [savedQuote, ...(result?.quotes ?? [])] : result?.quotes ?? [];
  const selectedQuote = planningQuotes.find((quote) => quote.id === selectedQuoteId);
  const editingHasReceipt = Boolean(result?.entries.find((entry) => entry.id === editing)?.hasReceipt);

  return <main className="min-h-screen bg-slate-50 px-4 py-8"><div className="mx-auto max-w-3xl space-y-5">
    <Link href={isPrivateProject ? "/contractor/customers" : "/profile?tab=accepted-jobs"} className="text-sm font-semibold text-rose-700 underline">{isPrivateProject ? "Back to private customers" : "Back to accepted jobs"}</Link>
    <h1 className="text-2xl font-bold">{result ? `${result.job.title} — private finances` : "Private job finances"}</h1>
    {loading && <p role="status">Loading finances...</p>}
    {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded bg-emerald-50 p-3 text-emerald-800">{notice}</p>}
    {!loading && result && <>
      {!isPrivateProject && <><section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="font-bold">Existing quotes</h2>
        <p className="mt-1 text-sm text-slate-600">Quote values are not recorded revenue. Status and version identify each quote; no quote is automatically selected as the project value.</p>
        {result.hasMoreQuotes && <p className="mt-2 text-sm text-amber-800">Showing the 10 most recently updated quotes.</p>}
        {!result.quotes.length && <p className="mt-2 text-sm text-slate-600">No quotes for this job.</p>}
        <ul className="mt-2 space-y-1 text-sm">{result.quotes.map((quote) => <li key={quote.id}>
          {quote.title} · version {quote.version} · {quote.status} · {money(quote.totalCost * 100)}
        </li>)}</ul>
        <Link href="/contractor/quotes" className="mt-2 inline-block text-sm font-semibold text-rose-700 underline">Manage quotes</Link>
      </section>
      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="font-bold">Estimated project profit</h2>
        <p className="mt-1 text-sm text-slate-600">Choose a quote and enter planned costs below. This is a planning estimate, not received revenue or actual profit; draft and unaccepted quotes may change. Quote values are rounded to cents.</p>
        <label className="mt-2 block text-sm">Quote for this calculation
          <select disabled={savingQuote || loadingQuote} value={selectedQuoteId} onChange={(event) => { setSelectedQuoteId(event.target.value); setQuoteNotice(""); }} className="mt-1 w-full rounded border p-2">
            <option value="">Select a quote</option>
            {planningQuotes.map((quote) => <option key={quote.id} value={quote.id}>{quote.title} · version {quote.version} · {quote.status}</option>)}
          </select>
        </label>
        {quoteSelectionEnabled && <button type="button" disabled={savingQuote} onClick={savePlanningQuote} className="mt-2 text-sm font-semibold text-rose-700 underline disabled:opacity-50">Save planning quote</button>}
        {quoteError && <p role="alert" className="mt-2 text-sm text-red-700">{quoteError}</p>}
        {quoteNotice && <p role="status" className="mt-2 text-sm text-green-700">{quoteNotice}</p>}
        <p className="mt-2 text-sm">Planned costs: {money(estimatedCosts)}</p>
        {selectedQuote && estimated.length > 0
          ? <p>Estimated profit: <strong>{money(Math.round(selectedQuote.totalCost * 100) - estimatedCosts)}</strong></p>
          : <p className="text-sm text-slate-600">Select a quote and add at least one planned cost to calculate an estimate.</p>}
      </section></>}
      {isPrivateProject && <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="font-bold">Estimated project profit</h2>
        <p className="mt-1 text-sm text-slate-600">Enter the quoted value for planning. This does not create or send a quote and is not received revenue.</p>
        <label className="mt-2 block text-sm">Quoted value (CAD)
          <input disabled={savingQuote} inputMode="decimal" value={privateQuoteInput} onChange={(event) => { setPrivateQuoteInput(event.target.value); setQuoteNotice(""); }} className="mt-1 w-full rounded border p-2" />
        </label>
        <button type="button" disabled={savingQuote} onClick={savePrivateQuote} className="mt-2 text-sm font-semibold text-rose-700 underline disabled:opacity-50">Save quoted value</button>
        <PreliminaryLaborCalculator disabled={savingQuote} onUse={(value) => {
          if (privateQuoteInput && !window.confirm("Replace the current quoted value with this preliminary amount? Review and adjust it before saving.")) return;
          setPrivateQuoteInput((value / 100).toFixed(2)); setQuoteError(""); setQuoteNotice("Preliminary amount added to the form. Review and adjust it before saving.");
        }} />
        {quoteError && <p role="alert" className="mt-2 text-sm text-red-700">{quoteError}</p>}
        {quoteNotice && <p role="status" className="mt-2 text-sm text-green-700">{quoteNotice}</p>}
        <p className="mt-2">Planned costs: <strong>{money(estimatedCosts)}</strong></p>
        {savedPrivateQuoteCents !== null && estimated.length > 0
          ? <p>Estimated profit: <strong>{money(savedPrivateQuoteCents - estimatedCosts)}</strong></p>
          : <p className="text-sm text-slate-600">Save a quoted value and add at least one planned cost to calculate an estimate.</p>}
      </section>}
      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="font-bold">Recorded amounts</h2>
        <p className="mt-1 text-sm text-slate-600">Only manually entered amounts are included. A quote is not received revenue; these figures are not a complete profit or tax calculation.</p>
        {isPrivateProject && <div className="mt-2 border-b pb-2">
          <p>Customer-approved change-order price adjustments: <strong>{money(result?.approvedPriceAdjustmentCents ?? 0)}</strong></p>
          {(result?.unpricedApprovedChangeOrders ?? 0) > 0 && <p className="text-sm text-amber-800">{result?.unpricedApprovedChangeOrders} approved change request(s) did not specify a price adjustment; this subtotal is incomplete.</p>}
          <p className="text-sm text-slate-600">Approved change-order values are not revenue received. Only actual revenue entries below are recorded receipts.</p>
        </div>}
        <p className="mt-2">Revenue received: <strong>{money(revenue)}</strong></p>
        <p>Recorded expenses: <strong>{money(expenses)}</strong></p>
        <p>Recorded balance: <strong>{money(revenue - expenses)}</strong></p>
        {actual.some((item) => item.category === "revenue") && actual.some((item) => item.category !== "revenue")
          ? <p>Profit based on recorded amounts: <strong>{money(revenue - expenses)}</strong></p>
          : <p className="text-sm text-slate-600">Add received revenue and expenses to see profit based on recorded amounts.</p>}
        <ul className="mt-2 text-sm text-slate-600">{FINANCIAL_CATEGORIES.filter((category) => category !== "revenue").map((category) => <li key={category}>{labels[category]}: {money(actual.find((item) => item.category === category)?.amountCents ?? 0)}</li>)}</ul>
      </section>
      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="font-bold">Planned and recorded costs</h2>
        <p className="mt-1 text-sm text-slate-600">Compare amounts entered so far. Missing amounts are not assumed to be zero; recorded expenses may be incomplete.</p>
        {!FINANCIAL_CATEGORIES.some((category) => category !== "revenue" &&
          (actual.some((item) => item.category === category) || estimated.some((item) => item.category === category))) &&
          <p className="mt-2 text-sm text-slate-600">No costs recorded or planned yet.</p>}
        <ul className="mt-2 space-y-2 text-sm">{FINANCIAL_CATEGORIES.filter((category) => category !== "revenue").map((category) => {
          const planned = estimated.find((item) => item.category === category);
          const recorded = actual.find((item) => item.category === category);
          if (!planned && !recorded) return null;
          const difference = planned && recorded ? recorded.amountCents - planned.amountCents : null;
          return <li key={category}>
            <p className="font-semibold">{labels[category]}</p>
            <p>Planned: {planned ? money(planned.amountCents) : "Not entered"} · Recorded: {recorded ? money(recorded.amountCents) : "Not entered"}</p>
            {difference !== null && <p>{difference === 0 ? "Recorded equals planned." : `${money(Math.abs(difference))} ${difference > 0 ? "over" : "under"} planned so far.`}</p>}
          </li>;
        })}</ul>
      </section>
      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="font-bold">{editing ? "Edit entry" : "Add entry"}</h2>
        <form onSubmit={save} className="mt-3 space-y-3">
          <fieldset disabled={saving} onChange={() => setDirty(true)} className="space-y-3">
          <label className="block text-sm">Entry type
            <select className="mt-1 w-full rounded border p-2" value={form.basis} onChange={(event) => {
              const basis = event.target.value === "estimated" ? "estimated" : "actual";
              setForm((current) => ({ ...current, basis, category: basis === "estimated" && current.category === "revenue" ? "materials" : current.category }));
            }}><option value="actual">Actual recorded amount</option><option value="estimated" disabled={editingHasReceipt}>Planned cost</option></select>
          </label>
          <label className="block text-sm">Category
            <select className="mt-1 w-full rounded border p-2" value={form.category} onChange={(event) => {
              const category = FINANCIAL_CATEGORIES.find((item) => item === event.target.value);
              if (category) setForm((current) => ({ ...current, category }));
            }}>{FINANCIAL_CATEGORIES.filter((category) => (form.basis === "actual" && !editingHasReceipt) || category !== "revenue").map((category) => <option key={category} value={category}>{labels[category]}</option>)}</select>
          </label>
          <label className="block text-sm">Amount (CAD)
            <input required inputMode="decimal" className="mt-1 w-full rounded border p-2" value={form.amount} onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))} />
          </label>
          <label className="block text-sm">Description
            <input required maxLength={250} className="mt-1 w-full rounded border p-2" value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} />
          </label>
          <label className="block text-sm">Date (incurred or planned)
            <input required type="date" className="mt-1 w-full rounded border p-2" value={form.occurredOn} onChange={(event) => setForm((current) => ({ ...current, occurredOn: event.target.value }))} />
          </label>
          {form.basis === "actual" && form.category !== "revenue" && <>
            <p className="text-sm text-slate-600">Receipt details are optional and editable. Enter the total above; subtotal and taxes are not added to it. Paid AI extraction is not enabled.</p>
            <label className="block text-sm">Merchant (optional)
              <input maxLength={200} className="mt-1 w-full rounded border p-2" value={form.merchant} onChange={(event) => setForm((current) => ({ ...current, merchant: event.target.value }))} />
            </label>
            <label className="block text-sm">Subtotal (optional, CAD)
              <input inputMode="decimal" className="mt-1 w-full rounded border p-2" value={form.subtotal} onChange={(event) => setForm((current) => ({ ...current, subtotal: event.target.value }))} />
            </label>
            <label className="block text-sm">Taxes (optional, CAD)
              <input inputMode="decimal" className="mt-1 w-full rounded border p-2" value={form.tax} onChange={(event) => setForm((current) => ({ ...current, tax: event.target.value }))} />
            </label>
            <details><summary className="cursor-pointer text-sm font-semibold text-rose-700">Suggest details before saving</summary>
              <ReceiptTextSuggestions key={`${editing ?? "new"}:${receiptScanRevision}`} disabled={saving} onApply={(suggestions) => {
                const replacements = [
                  [form.amount, suggestions.total], [form.occurredOn, suggestions.occurredOn],
                  [form.merchant, suggestions.merchant], [form.subtotal, suggestions.subtotal], [form.tax, suggestions.tax],
                ];
                if (replacements.some(([current, suggested]) => current && suggested && current !== suggested) &&
                  !window.confirm("Replace the existing receipt details with these suggestions? Review them before saving.")) return;
                setForm((current) => ({
                  ...current, amount: suggestions.total ?? current.amount, occurredOn: suggestions.occurredOn ?? current.occurredOn,
                  merchant: suggestions.merchant ?? current.merchant, subtotal: suggestions.subtotal ?? current.subtotal,
                  tax: suggestions.tax ?? current.tax,
                }));
                setDirty(true); setError(""); setNotice("Review the suggested details before saving.");
              }} />
            </details>
            <p className="text-sm text-slate-600">Save the expense before attaching a receipt photo.</p>
          </>}
          </fieldset>
          <div className="flex gap-3"><button disabled={saving} className="rounded bg-rose-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{saving ? "Saving..." : "Save entry"}</button>
            {editing && <button type="button" disabled={saving} className="text-rose-700 underline" onClick={() => {
              if (dirty && !window.confirm("Discard your unsaved entry changes?")) return;
              setEditing(null); setForm(emptyForm()); setDirty(false);
            }}>Cancel editing</button>}</div>
        </form>
      </section>
      <section><h2 className="font-bold">Entries</h2>
        {result.hasMore && <p className="text-sm text-amber-800">Showing the most recent 200 entries; totals include all entries.</p>}
        {!result.entries.length && <p className="text-sm text-slate-600">No entries recorded.</p>}
        <ul className="mt-2 space-y-2">{result.entries.map((entry) => <li key={entry.id} className="rounded-xl bg-white p-4 shadow-sm">
          <p className="font-semibold">{entry.basis === "estimated" ? "Planned" : "Actual"} · {labels[entry.category]}: {money(entry.amountCents)}</p>
          <p className="text-sm">{entry.occurredOn.slice(0, 10)} · {entry.description}</p>
          {entry.merchant && <p className="text-sm">Merchant: {entry.merchant}</p>}
          {entry.subtotalCents !== null && <p className="text-sm">Subtotal: {money(entry.subtotalCents)}</p>}
          {entry.taxCents !== null && <p className="text-sm">Taxes: {money(entry.taxCents)}</p>}
          <button type="button" disabled={saving} className="text-sm font-semibold text-rose-700 underline" onClick={() => {
            if (dirty && !window.confirm("Discard your unsaved entry changes?")) return;
            setEditing(entry.id); setForm({
              basis: entry.basis, category: entry.category, amount: (entry.amountCents / 100).toFixed(2),
              description: entry.description, occurredOn: entry.occurredOn.slice(0, 10),
              merchant: entry.merchant || "", subtotal: entry.subtotalCents === null ? "" : (entry.subtotalCents / 100).toFixed(2),
              tax: entry.taxCents === null ? "" : (entry.taxCents / 100).toFixed(2),
            }); setDirty(false); setNotice(""); setError("");
          }}>Edit</button>
          {!entry.hasReceipt
            ? <button type="button" disabled={saving} className="ml-3 text-sm font-semibold text-rose-700 underline disabled:opacity-50" onClick={() => deleteEntry(entry)}>Delete</button>
            : <p className="mt-1 text-sm text-slate-600">{result.receiptRemovalEnabled ? "Remove the receipt before deleting this entry." : "Entries with receipt photos cannot be deleted yet."}</p>}
          {entry.basis === "actual" && entry.category !== "revenue" && (result.receiptUploadsEnabled
            ? entry.hasReceipt
              ? <>
                <a href={`${base}/${encodeURIComponent(entry.id)}/receipt`} target="_blank" rel="noopener noreferrer" className="ml-3 text-sm font-semibold text-rose-700 underline">View receipt</a>
                {result.receiptRemovalEnabled && <button type="button" disabled={saving} onClick={() => void removeReceipt(entry)} className="ml-3 text-sm font-semibold text-rose-700 underline disabled:opacity-50">Remove receipt</button>}
                <ReceiptTextSuggestions url={`${base}/${encodeURIComponent(entry.id)}/receipt`} aiEnabled={result.receiptAiEnabled === true} recoveryEnabled={result.receiptAiRecoveryEnabled === true} disabled={saving} onApply={(suggestions) => {
                  if (dirty && !window.confirm("Discard your unsaved entry changes and review these suggestions?")) return;
                  setEditing(entry.id);
                  setForm({
                    basis: entry.basis, category: entry.category,
                    amount: suggestions.total ?? (entry.amountCents / 100).toFixed(2),
                    description: entry.description,
                    occurredOn: suggestions.occurredOn ?? entry.occurredOn.slice(0, 10),
                    merchant: suggestions.merchant ?? entry.merchant ?? "",
                    subtotal: suggestions.subtotal ?? (entry.subtotalCents === null ? "" : (entry.subtotalCents / 100).toFixed(2)),
                    tax: suggestions.tax ?? (entry.taxCents === null ? "" : (entry.taxCents / 100).toFixed(2)),
                  });
                  setDirty(true); setError(""); setNotice("Review the suggested details in the expense form before saving.");
                }} />
              </>
              : <ReceiptUpload url={`${base}/${encodeURIComponent(entry.id)}/receipt`} onUploaded={() => load()} />
            : <p className="mt-1 text-sm text-slate-600">Receipt photos are unavailable.</p>)}
        </li>)}</ul>
      </section>
    </>}
  </div></main>;
}
