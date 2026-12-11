"use client";

import { useCallback, useEffect, useState } from "react";
import { createAppointmentIcs } from "@/lib/job-appointments/ical";

interface Appointment {
  id: string;
  startsAt: string;
  timeZone: string;
  durationMinutes: number;
  status: string;
  note: string | null;
  requestedByMe: boolean;
  canRespond: boolean;
  canCancel: boolean;
}

interface AppointmentResponse {
  jobTitle: string;
  appointments: Appointment[];
  canRequest: boolean;
}

export function JobAppointments({ jobId }: { jobId: string }) {
  const [available, setAvailable] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [jobTitle, setJobTitle] = useState("");
  const [canRequest, setCanRequest] = useState(false);
  const [startsAt, setStartsAt] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadAppointments = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/appointments`, {
      signal: signal ?? null,
    });
    if (signal?.aborted) return;
    if (response.status === 404) {
      setAvailable(false);
      setLoaded(true);
      return;
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Failed to load appointments");
    const result = data as AppointmentResponse;
    if (
      typeof result.jobTitle !== "string" ||
      !Array.isArray(result.appointments) ||
      typeof result.canRequest !== "boolean"
    ) {
      throw new Error("The appointments response was invalid");
    }
    setJobTitle(result.jobTitle);
    setAppointments(result.appointments);
    setCanRequest(result.canRequest);
    setAvailable(true);
    setLoaded(true);
  }, [jobId]);

  useEffect(() => {
    const controller = new AbortController();
    void loadAppointments(controller.signal)
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "Failed to load appointments");
        setLoaded(true);
      });
    return () => {
      controller.abort();
    };
  }, [loadAppointments]);

  const submitRequest = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/appointments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startsAt: new Date(startsAt).toISOString(),
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Toronto",
          durationMinutes,
          note,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Failed to request appointment");
      setStartsAt("");
      setNote("");
      setNotice("Appointment request sent.");
      await loadAppointments();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to request appointment");
    } finally {
      setSaving(false);
    }
  };

  const respond = async (appointmentId: string, action: "confirm" | "decline" | "cancel") => {
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/jobs/${encodeURIComponent(jobId)}/appointments/${encodeURIComponent(appointmentId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Failed to update appointment");
      setNotice(
        action === "confirm" ? "Appointment confirmed." :
          action === "decline" ? "Appointment declined." : "Appointment cancelled.",
      );
      await loadAppointments();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to update appointment");
    }
  };

  const downloadCalendarEvent = (appointment: Appointment) => {
    const file = createAppointmentIcs({
      id: appointment.id,
      title: `QuoteXbert: ${jobTitle}`,
      startsAt: new Date(appointment.startsAt),
      durationMinutes: appointment.durationMinutes,
      note: appointment.note,
    });
    const url = URL.createObjectURL(new Blob([file], { type: "text/calendar;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `quotexbert-appointment-${appointment.id}.ics`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  if (!loaded) return null;
  if (!available) return error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="job-appointments-heading">
      <h3 id="job-appointments-heading" className="text-lg font-semibold text-slate-900">
        Appointments
      </h3>
      <p className="mt-1 text-sm text-slate-600">
        Coordinate a time with the assigned homeowner or contractor. Requests are private to both participants.
      </p>

      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-3 text-sm text-green-700">{notice}</p>}

      {appointments.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-200">
          {appointments.map((appointment) => (
            <li key={appointment.id} className="py-4 first:pt-0 last:pb-0">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="font-medium text-slate-900">
                    {new Date(appointment.startsAt).toLocaleString(undefined, {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: appointment.timeZone,
                    })}
                    {" · "}{appointment.durationMinutes} minutes
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    {appointment.status === "requested"
                      ? appointment.requestedByMe ? "Request sent" : "Response needed"
                      : appointment.status.charAt(0).toUpperCase() + appointment.status.slice(1)}
                  </p>
                  {appointment.note && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{appointment.note}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {appointment.canRespond && (
                    <>
                      <button type="button" onClick={() => void respond(appointment.id, "confirm")} className="rounded-lg bg-green-700 px-3 py-2 text-sm font-medium text-white hover:bg-green-800">
                        Confirm
                      </button>
                      <button type="button" onClick={() => void respond(appointment.id, "decline")} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                        Decline
                      </button>
                    </>
                  )}
                  {appointment.canCancel && (
                    <button type="button" onClick={() => void respond(appointment.id, "cancel")} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                      Cancel
                    </button>
                  )}
                  {appointment.status === "confirmed" && (
                    <button
                      type="button"
                      onClick={() => downloadCalendarEvent(appointment)}
                      className="rounded-lg border border-brand px-3 py-2 text-sm font-medium text-brand hover:bg-slate-50"
                    >
                      Add to calendar
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {appointments.length === 0 && (
        <p className="mt-4 text-sm text-slate-600">No appointments have been requested for this job.</p>
      )}

      {canRequest && (
        <form onSubmit={submitRequest} className="mt-5 grid gap-3 border-t border-slate-200 pt-5">
          <label className="grid gap-1 text-sm font-medium text-slate-700">
            Date and time
            <input
              type="datetime-local"
              required
              value={startsAt}
              onChange={(event) => setStartsAt(event.target.value)}
              min={new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16)}
              className="min-h-11 rounded-lg border border-slate-300 px-3"
            />
          </label>
          <label className="grid gap-1 text-sm font-medium text-slate-700">
            Duration
            <select
              value={durationMinutes}
              onChange={(event) => setDurationMinutes(Number(event.target.value))}
              className="min-h-11 rounded-lg border border-slate-300 px-3"
            >
              {[30, 60, 90, 120, 180, 240].map((duration) => (
                <option key={duration} value={duration}>{duration} minutes</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium text-slate-700">
            Note (optional)
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={1000}
              rows={3}
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
          </label>
          <button type="submit" disabled={saving || !startsAt} className="min-h-11 rounded-lg bg-brand px-4 py-2 font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? "Sending request..." : "Request appointment"}
          </button>
        </form>
      )}
    </section>
  );
}
