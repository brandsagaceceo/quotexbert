"use client";

import { useEffect, useState } from "react";

type Preview = { startsAt: string; durationMinutes: number; officeType: "site_visit" | "project" | "other" };
const labels = { site_visit: "Site visit", project: "Project work", other: "Appointment" } as const;

export default function CustomerAppointmentConfirmationPage() {
  const [token, setToken] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const fragment = window.location.hash.slice(1);
    window.history.replaceState(null, "", window.location.pathname);
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(fragment)) { setLoading(false); return; }
    const controller = new AbortController();
    setToken(fragment);
    fetch("/api/customer-appointment-confirmation", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
      body: JSON.stringify({ token: fragment, action: "preview" }),
    }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load the appointment.");
      const value = data.appointment;
      if (!value || typeof value.startsAt !== "string" || !Number.isFinite(new Date(value.startsAt).getTime()) ||
          typeof value.durationMinutes !== "number" || typeof value.officeType !== "string" ||
          !Object.prototype.hasOwnProperty.call(labels, value.officeType)) throw new Error("Invalid appointment response.");
      if (!controller.signal.aborted) setPreview(value);
    }).catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load the appointment."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  const confirm = async () => {
    if (!token || busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/customer-appointment-confirmation", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, action: "confirm" }),
      });
      const data = await response.json();
      if (!response.ok || data.confirmed !== true) throw new Error(data.error || "Unable to confirm the appointment.");
      setConfirmed(true); setToken("");
    } catch (cause) { setError(`${cause instanceof Error ? cause.message : "Unable to confirm the appointment."} If the result is uncertain, contact the contractor separately.`); }
    finally { setBusy(false); }
  };
  return <main className="mx-auto max-w-xl px-4 py-10">
    <h1 className="text-2xl font-bold">Confirm your appointment</h1>
    {loading && <p role="status" className="mt-4">Loading appointment...</p>}
    {error && <p role="alert" className="mt-4 text-red-700">{error}</p>}
    {confirmed ? <p role="status" className="mt-4">Your confirmation was recorded. No message was sent; contact the contractor separately if needed.</p>
      : preview ? <div className="mt-4 space-y-3">
        <p>{labels[preview.officeType]} · {new Date(preview.startsAt).toLocaleString()} (your device time) · {preview.durationMinutes} minutes</p>
        <p className="text-sm text-slate-600">Confirm only if this matches the appointment you arranged with the contractor.</p>
        <button type="button" disabled={busy} onClick={confirm} className="rounded bg-rose-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? "Confirming..." : "Confirm appointment"}</button>
      </div> : !loading && !error && <p className="mt-4">Open the confirmation link supplied by your contractor. Reopening the link is required after reloading this page.</p>}
  </main>;
}
