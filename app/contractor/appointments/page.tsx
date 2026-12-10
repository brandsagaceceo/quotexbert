"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { JobAppointments } from "@/components/JobAppointments";
import { useAuth } from "@/lib/hooks/useAuth";

type Appointment = {
  id: string;
  startsAt: string;
  timeZone: string;
  durationMinutes: number;
  status: string;
  job: { id: string; title: string };
};

export default function ContractorAppointmentsPage() {
  const { authUser, isSignedIn, authLoading } = useAuth();
  const router = useRouter();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [selectedAppointmentId, setSelectedAppointmentId] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!isSignedIn) { router.push("/sign-in"); return; }
    if (authUser?.role !== "contractor") { router.push("/"); return; }
    const controller = new AbortController();
    setLoading(true); setError(""); setAppointments([]); setHasMore(false); setSelectedAppointmentId(null);
    fetch("/api/contractor/appointments", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load appointments.");
        if (!Array.isArray(data.appointments)) throw new Error("Invalid appointment response.");
        if (!controller.signal.aborted) { setAppointments(data.appointments); setHasMore(data.hasMore === true); }
      })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load appointments."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [authLoading, isSignedIn, authUser?.role, authUser?.id, router]);

  return <main className="min-h-screen bg-slate-50 px-4 py-8">
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/contractor/dashboard" className="text-sm font-semibold text-rose-700 underline">Back to dashboard</Link>
      <header>
        <h1 className="text-2xl font-bold text-slate-900">Upcoming appointments</h1>
        <p className="mt-1 text-sm text-slate-600">Requested and confirmed appointments for your assigned QuoteXbert jobs. Open the job controls to respond, cancel or export. Refresh this page after changes to update the list.</p>
      </header>
      {loading && <p role="status">Loading appointments...</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
      {!loading && !error && <>
        {hasMore && <p className="text-sm text-amber-800">Showing the next 100 appointments.</p>}
        {appointments.length === 0 && <p className="text-sm text-slate-600">No upcoming appointments.</p>}
        <ul className="space-y-3">{appointments.map((appointment) => <li key={appointment.id} className="rounded-xl bg-white p-4 shadow-sm">
          <h2 className="font-bold">{appointment.job.title}</h2>
          <p className="mt-1 text-sm">{new Date(appointment.startsAt).toLocaleString()} (your device time) · {appointment.durationMinutes} minutes</p>
          <p className="text-sm text-slate-600">{appointment.status}</p>
          <button type="button" className="mt-2 text-sm font-semibold text-rose-700 underline" onClick={() => setSelectedAppointmentId((current) => current === appointment.id ? null : appointment.id)}>
            {selectedAppointmentId === appointment.id ? "Close job controls" : "Manage job appointments"}
          </button>
          {selectedAppointmentId === appointment.id && <JobAppointments jobId={appointment.job.id} />}
        </li>)}</ul>
      </>}
    </div>
  </main>;
}
