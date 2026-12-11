"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/hooks/useAuth";
import { CustomerInquiryLinks } from "@/components/contractor/CustomerInquiryLinks";
import { PrivateCustomerProjects } from "@/components/contractor/PrivateCustomerProjects";
import { CustomerNoteHistory } from "@/components/contractor/CustomerNoteHistory";
import { CUSTOMER_SOURCES, CUSTOMER_STATUSES, type CustomerSource, type CustomerStatus } from "@/lib/contractor-crm/policy";
import { INQUIRY_CONSENT_TEXT, INQUIRY_CONSENT_VERSION } from "@/lib/contractor-crm/inquiries";

type Customer = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  source: CustomerSource;
  status: CustomerStatus;
  notes: string;
  nextFollowUpAt: string | null;
  inquiryConsentAt?: string | null;
  inquiryConsentVersion?: string | null;
  projects: Array<{ conversationId: string; job: { id: string; title: string; status: string } }>;
};
type Project = { id: string; job: { title: string }; otherParticipant: { name: string | null; email: string } };
type FollowUp = Omit<Customer, "projects" | "nextFollowUpAt"> & { nextFollowUpAt: string };
type Form = {
  name: string; email: string; phone: string; source: CustomerSource; status: CustomerStatus;
  notes: string; nextFollowUpAt: string; conversationId: string;
};
const emptyForm = (): Form => ({ name: "", email: "", phone: "", source: "manual", status: "new", notes: "", nextFollowUpAt: "", conversationId: "" });
const sourceLabels: Record<CustomerSource, string> = { manual: "Manual", external: "External inquiry", quotexbert: "QuoteXbert project" };

function localDateTime(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const part = (number: number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T${part(date.getHours())}:${part(date.getMinutes())}:${part(date.getSeconds())}`;
}

export default function ContractorCustomersPage() {
  const { authUser, isSignedIn, authLoading } = useAuth();
  const router = useRouter();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [hasMoreFollowUps, setHasMoreFollowUps] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(false);
  const [inquiriesEnabled, setInquiriesEnabled] = useState(false);
  const [privateProjectsEnabled, setPrivateProjectsEnabled] = useState(false);
  const [privateProjectFinancesEnabled, setPrivateProjectFinancesEnabled] = useState(false);
  const [privateProjectChangeOrdersEnabled, setPrivateProjectChangeOrdersEnabled] = useState(false);
  const [privateProjectCompletionsEnabled, setPrivateProjectCompletionsEnabled] = useState(false);
  const [customerRemindersEnabled, setCustomerRemindersEnabled] = useState(false);
  const [customerNotesEnabled, setCustomerNotesEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const paginationRequest = useRef<AbortController | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [projectsError, setProjectsError] = useState("");
  const [limits, setLimits] = useState({ customers: false, projects: false });

  const loadCustomers = async (signal?: AbortSignal, cursor?: string) => {
    const url = cursor ? `/api/contractor/customers?cursor=${encodeURIComponent(cursor)}` : "/api/contractor/customers";
    const response = await fetch(url, { cache: "no-store", signal: signal ?? null });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load private customers.");
    if (!Array.isArray(data.customers) || !Array.isArray(data.followUps) ||
      (data.hasMoreCustomers === true && typeof data.nextCustomerCursor !== "string")) throw new Error("The customer response is invalid.");
    if (signal?.aborted) return;
    const incoming: Customer[] = data.customers;
    setCustomers((current) => cursor ? [...current, ...incoming.filter((item) => !current.some((existing) => existing.id === item.id))] : incoming);
    setNextCursor(data.nextCustomerCursor ?? null);
    setInquiriesEnabled(data.externalInquiryEnabled === true);
    setPrivateProjectsEnabled(data.privateProjectsEnabled === true);
    setPrivateProjectFinancesEnabled(data.privateProjectFinancesEnabled === true);
    setPrivateProjectChangeOrdersEnabled(data.privateProjectChangeOrdersEnabled === true);
    setPrivateProjectCompletionsEnabled(data.privateProjectCompletionsEnabled === true);
    setCustomerRemindersEnabled(data.customerRemindersEnabled === true);
    setCustomerNotesEnabled(data.customerNotesEnabled === true);
    setFollowUps(data.followUps);
    setHasMoreFollowUps(data.hasMoreFollowUps === true);
    setLimits((current) => ({ customers: data.hasMoreCustomers === true, projects: (Boolean(cursor) && current.projects) || data.projectHistoryLimited === true }));
    setAvailable(true);
  };

  useEffect(() => {
    paginationRequest.current?.abort();
    if (authLoading) return;
    if (!isSignedIn) { router.push("/sign-in"); return; }
    if (authUser?.role !== "contractor") { router.push("/"); return; }
    const controller = new AbortController();
    setLoading(true); setLoadingMore(false); setAvailable(false); setError("");
    loadCustomers(controller.signal)
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load customers."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); paginationRequest.current?.abort(); };
  }, [authLoading, isSignedIn, authUser?.role, authUser?.id, router]);

  const loadMore = async () => {
    if (!nextCursor || loadingMore || saving) return;
    const controller = new AbortController();
    paginationRequest.current = controller;
    setLoadingMore(true); setError("");
    try { await loadCustomers(controller.signal, nextCursor); }
    catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load more customers."); }
    finally { if (!controller.signal.aborted) setLoadingMore(false); }
  };

  useEffect(() => {
    if (editing || form.source !== "quotexbert" || !authUser?.id) return;
    const controller = new AbortController();
    setProjectsError("");
    fetch(`/api/conversations?userId=${encodeURIComponent(authUser.id)}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Unable to load project conversations.");
        const data: unknown = await response.json();
        if (!Array.isArray(data)) throw new Error("Invalid project conversation response.");
        if (!controller.signal.aborted) setProjects(data.filter((item) => item?.job?.isSeeded === false));
      })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setProjectsError(cause instanceof Error ? cause.message : "Unable to load projects."); });
    return () => controller.abort();
  }, [editing, form.source, authUser?.id]);

  const change = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setDirty(true);
    setNotice("");
  };
  const startEditing = (customer: Customer) => {
    if (dirty && !window.confirm("Discard your unsaved customer changes?")) return;
    setEditing(customer.id);
    setForm({
      name: customer.name, email: customer.email || "", phone: customer.phone || "",
      source: customer.source, status: customer.status, notes: customer.notes,
      nextFollowUpAt: localDateTime(customer.nextFollowUpAt), conversationId: "",
    });
    setDirty(false); setError(""); setNotice("");
  };
  const reset = () => {
    if (dirty && !window.confirm("Discard your unsaved customer changes?")) return;
    setEditing(null); setForm(emptyForm()); setDirty(false); setError(""); setNotice("");
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || loadingMore) return;
    const followUp = form.nextFollowUpAt ? new Date(form.nextFollowUpAt) : null;
    if (followUp && !Number.isFinite(followUp.getTime())) { setError("Enter a valid follow-up date."); return; }
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch(editing ? `/api/contractor/customers/${encodeURIComponent(editing)}` : "/api/contractor/customers", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, nextFollowUpAt: followUp ? followUp.toISOString() : "" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save the customer.");
      setEditing(null); setForm(emptyForm()); setDirty(false);
      setNotice("Customer saved privately. No message or reminder was sent.");
      try {
        await loadCustomers();
      } catch (reloadError) {
        console.error("[CONTRACTOR CRM] Refresh failed after saving", reloadError);
        setError("Customer was saved, but the list could not be refreshed. Reload the page.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save the customer.");
    } finally { setSaving(false); }
  };

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <Link href="/contractor/dashboard" className="text-sm font-semibold text-rose-700 underline">Back to dashboard</Link>
        <header>
          <h1 className="text-2xl font-bold text-slate-900">Private customers</h1>
          <p className="mt-1 text-sm text-slate-600">Manage your own contacts and follow-up dates. Notes are private to your contractor account; nothing is sent automatically.</p>
        </header>
        {loading && <p role="status">Loading customers...</p>}
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
        {!loading && available && (
          <>
          {inquiriesEnabled && <CustomerInquiryLinks />}
          <section className="rounded-xl bg-white p-5 shadow-sm">
            <h2 className="text-lg font-bold">Follow-ups due within seven days</h2>
            <p className="mt-1 text-sm text-slate-600">{customerRemindersEnabled
              ? "Includes overdue active and new customers. In-app reminders are configured; scheduled delivery is not guaranteed."
              : "Includes overdue active and new customers. Check this list manually; in-app reminders are not enabled."}</p>
            {hasMoreFollowUps && <p className="mt-2 text-sm text-amber-800">Showing the first 20 follow-ups.</p>}
            {!followUps.length && <p className="mt-2 text-sm text-slate-600">No follow-ups due.</p>}
            <ul className="mt-2 space-y-1 text-sm">{followUps.map((followUp) => <li key={followUp.id}>
              {followUp.name} — {new Date(followUp.nextFollowUpAt).toLocaleString()}{" "}
              <button type="button" className="font-semibold text-rose-700 underline" onClick={() => startEditing({ ...followUp, projects: [] })}>Edit</button>
            </li>)}</ul>
          </section>
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl bg-white p-5 shadow-sm">
              <h2 className="text-lg font-bold">{editing ? "Edit customer" : "Add customer"}</h2>
              <form onSubmit={save} className="mt-4 space-y-3">
                {!editing && <label className="block text-sm font-medium">Source
                  <select value={form.source} onChange={(event) => {
                    const source = CUSTOMER_SOURCES.find((item) => item === event.target.value);
                    if (source) setForm((current) => ({ ...current, source, conversationId: "" }));
                    setDirty(true);
                  }} className="mt-1 w-full rounded border border-slate-300 p-2">
                    {CUSTOMER_SOURCES.map((source) => <option key={source} value={source}>{sourceLabels[source]}</option>)}
                  </select>
                </label>}
                {!editing && form.source === "quotexbert" && <label className="block text-sm font-medium">Existing project conversation
                  <select required value={form.conversationId} onChange={(event) => change("conversationId", event.target.value)} className="mt-1 w-full rounded border border-slate-300 p-2">
                    <option value="">Select a conversation</option>
                    {projects.map((project) => <option key={project.id} value={project.id}>{project.job.title} — {project.otherParticipant.name || project.otherParticipant.email}</option>)}
                  </select>
                  {projectsError && <span role="alert" className="block text-red-700">{projectsError}</span>}
                </label>}
                <label className="block text-sm font-medium">Customer name
                  <input required maxLength={120} value={form.name} onChange={(event) => change("name", event.target.value)} className="mt-1 w-full rounded border border-slate-300 p-2" />
                </label>
                <label className="block text-sm font-medium">Email (optional)
                  <input type="email" maxLength={254} value={form.email} onChange={(event) => change("email", event.target.value)} className="mt-1 w-full rounded border border-slate-300 p-2" />
                </label>
                <label className="block text-sm font-medium">Phone (optional)
                  <input type="tel" maxLength={40} value={form.phone} onChange={(event) => change("phone", event.target.value)} className="mt-1 w-full rounded border border-slate-300 p-2" />
                </label>
                <label className="block text-sm font-medium">Status
                  <select value={form.status} onChange={(event) => {
                    const status = CUSTOMER_STATUSES.find((item) => item === event.target.value);
                    if (status) change("status", status);
                  }} className="mt-1 w-full rounded border border-slate-300 p-2">
                    {CUSTOMER_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
                  </select>
                </label>
                <label className="block text-sm font-medium">Follow-up date and time (your device time)
                  <input type="datetime-local" step="1" value={form.nextFollowUpAt} onChange={(event) => change("nextFollowUpAt", event.target.value)} className="mt-1 w-full rounded border border-slate-300 p-2" />
                </label>
                <label className="block text-sm font-medium">Private notes
                  <textarea rows={4} maxLength={10_000} value={form.notes} onChange={(event) => change("notes", event.target.value)} className="mt-1 w-full rounded border border-slate-300 p-2" />
                </label>
                <div className="flex flex-wrap gap-3">
                  <button disabled={saving || loadingMore} className="rounded bg-rose-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving..." : "Save customer"}</button>
                  {editing && <button type="button" disabled={saving} onClick={reset} className="text-sm font-semibold text-rose-700 underline">Cancel editing</button>}
                </div>
              </form>
            </section>
            <section className="space-y-3">
              <h2 className="text-lg font-bold">Your customers</h2>
              {limits.customers && <p className="text-sm text-amber-800">More customers are available.</p>}
              {limits.projects && <p className="text-sm text-amber-800">Project history is limited to 200 recent conversations.</p>}
              {!customers.length && <p className="text-sm text-slate-600">No private customer records yet.</p>}
              {customers.map((customer) => (
                <article key={customer.id} className="rounded-xl bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div><h3 className="font-bold">{customer.name}</h3><p className="text-sm text-slate-600">{customer.status} · {sourceLabels[customer.source]}</p></div>
                    <button type="button" onClick={() => startEditing(customer)} className="text-sm font-semibold text-rose-700 underline">Edit</button>
                  </div>
                  {customer.email && <p className="mt-2 break-all text-sm">{customer.email}</p>}
                  {customer.phone && <p className="text-sm">{customer.phone}</p>}
                  {(customer.inquiryConsentAt || customer.inquiryConsentVersion) && <div className="mt-2 text-sm text-slate-600">
                    <p>Inquiry consent recorded: {customer.inquiryConsentAt && Number.isFinite(Date.parse(customer.inquiryConsentAt)) ? new Date(customer.inquiryConsentAt).toLocaleString() : "time unavailable"}</p>
                    <p>{customer.inquiryConsentVersion === INQUIRY_CONSENT_VERSION ? INQUIRY_CONSENT_TEXT : "Consent wording unavailable for this version."}</p>
                    <p>This is not verified identity or marketing consent.</p>
                  </div>}
                  {customer.nextFollowUpAt && <p className="mt-2 text-sm text-slate-700">Follow up: {new Date(customer.nextFollowUpAt).toLocaleString()}</p>}
                  {customer.notes && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{customer.notes}</p>}
                  {customerNotesEnabled && <CustomerNoteHistory customerId={customer.id} />}
                  {customer.projects.length > 0 && <div className="mt-3"><h4 className="text-sm font-semibold">QuoteXbert projects</h4>
                    <ul className="mt-1 space-y-1 text-sm">{customer.projects.map((project) => <li key={project.conversationId}>
                      <Link href={`/conversations?conversationId=${encodeURIComponent(project.conversationId)}`} className="text-rose-700 underline">{project.job.title}</Link> <span className="text-slate-500">({project.job.status})</span>
                    </li>)}</ul>
                  </div>}
                  {privateProjectsEnabled && <PrivateCustomerProjects customerId={customer.id} financesEnabled={privateProjectFinancesEnabled} changeOrdersEnabled={privateProjectChangeOrdersEnabled} completionsEnabled={privateProjectCompletionsEnabled} />}
                </article>
              ))}
              {limits.customers && <button type="button" disabled={saving || loadingMore} onClick={() => void loadMore()} className="text-sm font-semibold text-rose-700 underline disabled:opacity-50">{loadingMore ? "Loading customers..." : "Load more customers"}</button>}
            </section>
          </div>
          </>
        )}
      </div>
    </main>
  );
}
