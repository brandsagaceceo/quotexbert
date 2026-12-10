"use client";

import { useState } from "react";

export function CustomerAppointmentConfirmationLink({ appointmentId }: { appointmentId: string }) {
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const create = async () => {
    if (busy) return;
    setBusy(true); setError(""); setLink("");
    try {
      const response = await fetch(`/api/contractor/appointments/${encodeURIComponent(appointmentId)}/confirmation-link`, {
        method: "POST", headers: { "Content-Type": "application/json" },
      });
      const data = await response.json();
      if (!response.ok || typeof data.token !== "string" || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(data.token)) {
        throw new Error(data.error || "Unable to create the confirmation link.");
      }
      setLink(`${window.location.origin}/customer-appointment-confirmation#${data.token}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to create the confirmation link."); }
    finally { setBusy(false); }
  };
  return <div className="mt-2 text-sm">
    <button type="button" disabled={busy} onClick={create} className="font-semibold text-rose-700 underline disabled:opacity-50">Create customer confirmation link</button>
    <p className="mt-1 text-slate-600">Share only with the intended customer. No message is sent. The link expires within 24 hours or at the appointment time, and changes to the appointment invalidate it.</p>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {link && <label className="mt-2 block">Confirmation link
      <input readOnly value={link} onFocus={(event) => event.currentTarget.select()} className="mt-1 w-full rounded border p-2" />
    </label>}
  </div>;
}
