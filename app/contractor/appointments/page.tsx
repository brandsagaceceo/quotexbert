"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { JobAppointments } from "@/components/JobAppointments";
import { createAppointmentIcs } from "@/lib/job-appointments/ical";
import { useAuth } from "@/lib/hooks/useAuth";
import { CustomerAppointmentConfirmationLink } from "@/components/contractor/CustomerAppointmentConfirmationLink";

type CommonAppointment = { id: string; startsAt: string; durationMinutes: number; status: string };
type Appointment = CommonAppointment & (
  | { kind: "job"; job: { id: string; title: string } }
  | { kind: "customer"; customer: { id: string; name: string }; officeType: "site_visit" | "project" | "other"; note: string | null; privateProject?: { id: string; title: string } | null }
);
type Customer = { id: string; name: string };
type PrivateProject = { id: string; title: string; status: string };
const types = { site_visit: "Site visit", project: "Project work", other: "Other appointment" } as const;
function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function ContractorAppointmentsPage() {
  const { authUser, isSignedIn, authLoading } = useAuth();
  const router = useRouter();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [externalEnabled, setExternalEnabled] = useState(false);
  const [confirmationLinksEnabled, setConfirmationLinksEnabled] = useState(false);
  const [projectLinksEnabled, setProjectLinksEnabled] = useState(false);
  const [privateProjects, setPrivateProjects] = useState<PrivateProject[]>([]);
  const [privateProjectId, setPrivateProjectId] = useState("");
  const [projectError, setProjectError] = useState("");
  const [projectLimited, setProjectLimited] = useState(false);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [customerLimited, setCustomerLimited] = useState(false);
  const [nextCustomerCursor, setNextCustomerCursor] = useState<string | null>(null);
  const [customerError, setCustomerError] = useState("");
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const paginationRequest = useRef<AbortController | null>(null);
  const [selectedAppointmentId, setSelectedAppointmentId] = useState<string | null>(null);
  const [customerId, setCustomerId] = useState("");
  const [officeType, setOfficeType] = useState<keyof typeof types>("site_visit");
  const [startsAt, setStartsAt] = useState("");
  const [duration, setDuration] = useState(60);
  const [note, setNote] = useState("");
  const [reschedulingId, setReschedulingId] = useState<string | null>(null);
  const [rescheduledAt, setRescheduledAt] = useState("");
  const [rescheduledDuration, setRescheduledDuration] = useState(60);
  const [month, setMonth] = useState(() => localDateKey(new Date()).slice(0, 7));
  const [selectedDate, setSelectedDate] = useState("");

  const calendarRange = () => {
    const [yearText, monthText] = month.split("-");
    const year = Number(yearText);
    const monthIndex = Number(monthText) - 1;
    return new URLSearchParams({
      from: new Date(year, monthIndex, 1).toISOString(),
      until: new Date(year, monthIndex + 1, 1).toISOString(),
    });
  };
  const load = async (signal?: AbortSignal) => {
    const range = calendarRange();
    const response = await fetch(`/api/contractor/appointments?${range}`, { cache: "no-store", signal: signal ?? null });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load appointments.");
    if (!Array.isArray(data.appointments) || (data.hasMore === true && typeof data.nextCursor !== "string")) throw new Error("Invalid appointment response.");
    if (signal?.aborted) return;
    setAppointments(data.appointments); setHasMore(data.hasMore === true); setNextCursor(data.nextCursor ?? null); setAvailable(true);
    setExternalEnabled(data.externalSchedulingEnabled === true);
    setConfirmationLinksEnabled(data.confirmationLinksEnabled === true);
    setProjectLinksEnabled(data.privateProjectAppointmentsEnabled === true);
    setCustomers([]); setCustomerId(""); setCustomerLimited(false); setNextCustomerCursor(null); setCustomerError("");
    if (data.externalSchedulingEnabled === true) {
      try {
        const customerResponse = await fetch("/api/contractor/customers", { cache: "no-store", signal: signal ?? null });
        const customerData = await customerResponse.json();
        if (!customerResponse.ok || !Array.isArray(customerData.customers) ||
          (customerData.hasMoreCustomers === true && typeof customerData.nextCustomerCursor !== "string")) throw new Error(customerData.error || "Unable to load customers.");
        if (!signal?.aborted) {
          setCustomers(customerData.customers);
          setCustomerLimited(customerData.hasMoreCustomers === true);
          setNextCustomerCursor(customerData.nextCustomerCursor ?? null);
        }
      } catch (cause) {
        if (!signal?.aborted) setCustomerError(cause instanceof Error ? cause.message : "Unable to load customers.");
      }
    }
  };
  useEffect(() => {
    paginationRequest.current?.abort();
    if (authLoading) return;
    if (!isSignedIn) { router.push("/sign-in"); return; }
    if (authUser?.role !== "contractor") { router.push("/"); return; }
    const controller = new AbortController();
    setLoading(true); setBusy(false); setAvailable(false); setError(""); setAppointments([]); setHasMore(false); setNextCursor(null); setCustomers([]); setExternalEnabled(false); setConfirmationLinksEnabled(false); setProjectLinksEnabled(false); setSelectedAppointmentId(null); setReschedulingId(null);
    load(controller.signal)
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load appointments."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); paginationRequest.current?.abort(); };
  }, [authLoading, isSignedIn, authUser?.role, authUser?.id, router, month]);

  const loadMore = async () => {
    if (busy || !nextCursor) return;
    const controller = new AbortController();
    paginationRequest.current = controller;
    setBusy(true); setError("");
    try {
      const range = calendarRange();
      range.set("cursor", nextCursor);
      const response = await fetch(`/api/contractor/appointments?${range}`, { cache: "no-store", signal: controller.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load more appointments.");
      if (!Array.isArray(data.appointments) || (data.hasMore === true && typeof data.nextCursor !== "string")) throw new Error("Invalid appointment response.");
      if (controller.signal.aborted) return;
      setAppointments((current) => [...current, ...data.appointments]);
      setHasMore(data.hasMore === true); setNextCursor(data.nextCursor ?? null);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load more appointments.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  const loadMoreCustomers = async () => {
    if (busy || !nextCustomerCursor) return;
    const controller = new AbortController();
    paginationRequest.current = controller;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/contractor/customers?cursor=${encodeURIComponent(nextCustomerCursor)}`, { cache: "no-store", signal: controller.signal });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.customers) ||
        (data.hasMoreCustomers === true && typeof data.nextCustomerCursor !== "string")) throw new Error(data.error || "Unable to load more customers.");
      if (controller.signal.aborted) return;
      const incoming: Customer[] = data.customers;
      setCustomers((current) => [...current, ...incoming.filter((item) => !current.some((existing) => existing.id === item.id))]);
      setCustomerLimited(data.hasMoreCustomers === true); setNextCustomerCursor(data.nextCustomerCursor ?? null);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load more customers.");
    } finally { if (!controller.signal.aborted) setBusy(false); }
  };

  useEffect(() => {
    setPrivateProjects([]); setPrivateProjectId(""); setProjectError(""); setProjectLimited(false);
    if (!projectLinksEnabled || !customerId) { setProjectsLoading(false); return; }
    const controller = new AbortController();
    setProjectsLoading(true);
    fetch(`/api/contractor/customers/${encodeURIComponent(customerId)}/projects`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.projects)) throw new Error(data.error || "Unable to load private projects.");
        if (!controller.signal.aborted) {
          setPrivateProjects(data.projects.filter((project: PrivateProject) => project.status === "draft"));
          setProjectLimited(data.hasMore === true);
        }
      })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setProjectError(cause instanceof Error ? cause.message : "Unable to load private projects."); })
      .finally(() => { if (!controller.signal.aborted) setProjectsLoading(false); });
    return () => controller.abort();
  }, [customerId, projectLinksEnabled]);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const date = new Date(startsAt);
    if (!startsAt || !Number.isFinite(date.getTime())) { setError("Choose a valid date and time."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/contractor/appointments", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId, officeType, startsAt: date.toISOString(), durationMinutes: duration, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Toronto", note, ...(privateProjectId ? { privateProjectId } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save the appointment.");
      setStartsAt(""); setNote(""); setNotice("Appointment saved. No confirmation was sent.");
      try { await load(); } catch { setError("Appointment was saved, but the list could not be refreshed. Reload the page."); }
    } catch (cause) { setError(`${cause instanceof Error ? cause.message : "Unable to save the appointment."} Reload before retrying if the result is uncertain.`); }
    finally { setBusy(false); }
  };
  const update = async (appointmentId: string, action: "confirm" | "cancel") => {
    if (busy) return;
    if (action === "confirm" && !window.confirm("Only mark this confirmed if the customer confirmed separately. No message will be sent. Continue?")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/contractor/appointments/${encodeURIComponent(appointmentId)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to update the appointment.");
      setNotice(action === "confirm" ? "Customer confirmation recorded. No message was sent." : "Appointment cancelled. No message was sent.");
      try { await load(); } catch { setError("Appointment was updated, but the list could not be refreshed. Reload the page."); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to update the appointment."); }
    finally { setBusy(false); }
  };
  const reschedule = async (event: React.FormEvent, appointment: Extract<Appointment, { kind: "customer" }>) => {
    event.preventDefault();
    if (busy) return;
    const date = new Date(rescheduledAt);
    if (!rescheduledAt || !Number.isFinite(date.getTime())) { setError("Choose a valid date and time."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/contractor/appointments/${encodeURIComponent(appointment.id)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reschedule", startsAt: date.toISOString(), durationMinutes: rescheduledDuration, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Toronto" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to reschedule the appointment.");
      setReschedulingId(null); setRescheduledAt("");
      setNotice("Appointment rescheduled. Confirm the new time with the customer separately; no message was sent.");
      try { await load(); } catch { setError("Appointment was updated, but the list could not be refreshed. Reload the page."); }
    } catch (cause) { setError(`${cause instanceof Error ? cause.message : "Unable to reschedule the appointment."} Reload before retrying if the result is uncertain.`); }
    finally { setBusy(false); }
  };
  const exportCustomerAppointment = (appointment: Extract<Appointment, { kind: "customer" }>) => {
    const file = createAppointmentIcs({
      id: appointment.id, title: `${types[appointment.officeType]}: ${appointment.customer.name}`,
      startsAt: new Date(appointment.startsAt), durationMinutes: appointment.durationMinutes, note: appointment.note,
    });
    const url = URL.createObjectURL(new Blob([file], { type: "text/calendar;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = `quotexbert-appointment-${appointment.id}.ics`;
    document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  const [yearText = "", monthText = ""] = month.split("-");
  const year = Number(yearText);
  const monthNumber = Number(monthText);
  const firstDay = new Date(year, monthNumber - 1, 1).getDay();
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const monthlyAppointments = appointments.filter((appointment) => localDateKey(new Date(appointment.startsAt)).startsWith(`${month}-`));
  const visibleAppointments = selectedDate
    ? monthlyAppointments.filter((appointment) => localDateKey(new Date(appointment.startsAt)) === selectedDate)
    : monthlyAppointments;

  return <main className="min-h-screen bg-slate-50 px-4 py-8">
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/contractor/dashboard" className="text-sm font-semibold text-rose-700 underline">Back to dashboard</Link>
      <header>
        <h1 className="text-2xl font-bold text-slate-900">Upcoming appointments</h1>
        <p className="mt-1 text-sm text-slate-600">Appointments for assigned jobs and, when available, your private customers. Private customer appointments never send messages automatically.</p>
      </header>
      {loading && <p role="status">Loading appointments...</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-800">{notice}</p>}
      {!loading && externalEnabled && <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="font-bold">Schedule a private customer</h2>
        <p className="mt-1 text-sm text-slate-600">This only creates a private calendar entry. Contact the customer separately and record their confirmation below.</p>
        {customerError && <p role="alert" className="text-sm text-red-700">{customerError}</p>}
        {customerLimited && <button type="button" disabled={busy} onClick={() => void loadMoreCustomers()} className="text-sm font-semibold text-rose-700 underline disabled:opacity-50">Load more customers</button>}
        {!customers.length && !customerError && <p className="text-sm text-slate-600">Add a private customer before scheduling.</p>}
        <form onSubmit={create} className="mt-3 space-y-3">
          <fieldset disabled={busy || Boolean(customerError) || !customers.length} className="space-y-3">
            <label className="block text-sm">Customer
              <select required value={customerId} onChange={(event) => { setPrivateProjectId(""); setPrivateProjects([]); setCustomerId(event.target.value); }} className="mt-1 w-full rounded border p-2">
                <option value="">Choose a customer</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
              </select>
            </label>
            {projectLinksEnabled && customerId && <>
              <label className="block text-sm">Private project (optional)
                <select disabled={projectsLoading || Boolean(projectError)} value={privateProjectId} onChange={(event) => setPrivateProjectId(event.target.value)} className="mt-1 w-full rounded border p-2">
                  <option value="">No linked project</option>{privateProjects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
                </select>
              </label>
              {projectsLoading && <p className="text-sm text-slate-600">Loading private projects...</p>}
              {projectError && <p role="alert" className="text-sm text-red-700">{projectError} You can still schedule without a project.</p>}
              {projectLimited && <p className="text-sm text-amber-800">Showing projects from the 100 most recently updated records.</p>}
            </>}
            <label className="block text-sm">Type
              <select value={officeType} onChange={(event) => {
                const type = Object.keys(types).find((key): key is keyof typeof types => key === event.target.value);
                if (type) setOfficeType(type);
              }} className="mt-1 w-full rounded border p-2">{Object.entries(types).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
            </label>
            <label className="block text-sm">Date and time (your device time)
              <input type="datetime-local" required value={startsAt} onChange={(event) => setStartsAt(event.target.value)} className="mt-1 w-full rounded border p-2" />
            </label>
            <label className="block text-sm">Duration
              <select value={duration} onChange={(event) => setDuration(Number(event.target.value))} className="mt-1 w-full rounded border p-2">{[30, 60, 90, 120, 180, 240].map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}</select>
            </label>
            <label className="block text-sm">Private note (optional)
              <textarea maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} className="mt-1 w-full rounded border p-2" />
            </label>
            <button className="rounded bg-rose-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Save appointment</button>
          </fieldset>
        </form>
      </section>}
      {!loading && available && <>
        {hasMore && <p className="text-sm text-amber-800">More appointments are available. Calendar counts include loaded appointments only.</p>}
        <section className="rounded-xl bg-white p-5 shadow-sm" aria-label="Appointment calendar">
          <label className="block text-sm">Month
            <input type="month" min="2000-01" disabled={busy} value={month} onChange={(event) => {
              if (/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value) && event.target.value >= "2000-01") {
                setMonth(event.target.value); setSelectedDate("");
              }
            }} className="ml-3 rounded border p-2" />
          </label>
          <p className="mt-2 text-sm text-slate-600">Shows upcoming appointments in your device time. Select a day to filter the list.</p>
          <div className="mt-3 grid grid-cols-7 gap-1 text-center text-xs">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span key={day} className="font-semibold">{day}</span>)}
            {Array.from({ length: firstDay }, (_, index) => <span key={`blank-${index}`} />)}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const date = `${month}-${String(index + 1).padStart(2, "0")}`;
              const count = monthlyAppointments.filter((item) => localDateKey(new Date(item.startsAt)) === date).length;
              return <button key={date} type="button" aria-pressed={selectedDate === date}
                aria-label={`${date}: ${count} appointment${count === 1 ? "" : "s"}`}
                onClick={() => setSelectedDate((current) => current === date ? "" : date)}
                className={`min-h-12 rounded border p-1 ${selectedDate === date ? "border-rose-700 bg-rose-50" : "border-slate-200"}`}>
                <span className="block">{index + 1}</span>{count > 0 && <span className="text-rose-700">{count} appt.</span>}
              </button>;
            })}
          </div>
          {selectedDate && <button type="button" onClick={() => setSelectedDate("")} className="mt-3 text-sm font-semibold text-rose-700 underline">Show entire month</button>}
        </section>
        {visibleAppointments.length === 0 && <p className="text-sm text-slate-600">{hasMore ? "No loaded" : "No upcoming"} appointments for {selectedDate || month}.</p>}
        <ul className="space-y-3">{visibleAppointments.map((appointment) => <li key={`${appointment.kind}:${appointment.id}`} className="rounded-xl bg-white p-4 shadow-sm">
          <h2 className="font-bold">{appointment.kind === "job" ? appointment.job.title : `${types[appointment.officeType]} — ${appointment.customer.name}`}</h2>
          <p className="mt-1 text-sm">{new Date(appointment.startsAt).toLocaleString()} (your device time) · {appointment.durationMinutes} minutes</p>
          <p className="text-sm text-slate-600">{appointment.kind === "customer" && appointment.status === "requested" ? "Not yet confirmed" : appointment.status}</p>
          {appointment.kind === "job" ? <>
            <button type="button" className="mt-2 text-sm font-semibold text-rose-700 underline" onClick={() => setSelectedAppointmentId((current) => current === appointment.id ? null : appointment.id)}>
              {selectedAppointmentId === appointment.id ? "Close job controls" : "Manage job appointments"}
            </button>
            {selectedAppointmentId === appointment.id && <JobAppointments jobId={appointment.job.id} />}
          </> : <>
            {appointment.privateProject && <p className="mt-1 text-sm">Project: {appointment.privateProject.title}</p>}
            {appointment.note && <p className="mt-1 whitespace-pre-wrap text-sm">{appointment.note}</p>}
            {confirmationLinksEnabled && appointment.status === "requested" && <CustomerAppointmentConfirmationLink appointmentId={appointment.id} />}
            <div className="mt-2 flex gap-4">
              {appointment.status === "requested" && <button type="button" disabled={busy} onClick={() => update(appointment.id, "confirm")} className="text-sm font-semibold text-rose-700 underline">Record customer confirmation</button>}
              <button type="button" disabled={busy} onClick={() => {
                setReschedulingId(appointment.id); setRescheduledAt(""); setRescheduledDuration(appointment.durationMinutes);
              }} className="text-sm font-semibold text-rose-700 underline">Reschedule</button>
              <button type="button" disabled={busy} onClick={() => update(appointment.id, "cancel")} className="text-sm font-semibold text-rose-700 underline">Cancel appointment</button>
              <button type="button" onClick={() => exportCustomerAppointment(appointment)} className="text-sm font-semibold text-rose-700 underline">Download calendar event</button>
            </div>
            {reschedulingId === appointment.id && <form onSubmit={(event) => reschedule(event, appointment)} className="mt-3 space-y-3">
              <p className="text-sm text-slate-600">The new time must be confirmed separately. Rescheduling clears any recorded confirmation and sends no message.</p>
              <label className="block text-sm">New date and time (your device time)
                <input type="datetime-local" required value={rescheduledAt} onChange={(event) => setRescheduledAt(event.target.value)} className="mt-1 w-full rounded border p-2" />
              </label>
              <label className="block text-sm">New duration
                <select value={rescheduledDuration} onChange={(event) => setRescheduledDuration(Number(event.target.value))} className="mt-1 w-full rounded border p-2">{[30, 60, 90, 120, 180, 240].map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}</select>
              </label>
              <div className="flex gap-4">
                <button disabled={busy} className="rounded bg-rose-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Save new time</button>
                <button type="button" disabled={busy} onClick={() => setReschedulingId(null)} className="text-sm font-semibold text-rose-700 underline">Keep current time</button>
              </div>
            </form>}
          </>}
        </li>)}</ul>
        {hasMore && <button type="button" disabled={busy} onClick={() => void loadMore()} className="text-sm font-semibold text-rose-700 underline disabled:opacity-50">Load more appointments</button>}
      </>}
    </div>
  </main>;
}
