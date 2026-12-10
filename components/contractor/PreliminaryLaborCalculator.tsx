"use client";

import { useState } from "react";
import Link from "next/link";
import { calculatePreliminaryLaborCostCents } from "@/lib/contractor-autopilot/policy";

type Rates = { hourlyRateCents: number; minimumCalloutFeeCents: number | null };
const money = (cents: number) => new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(cents / 100);

export function PreliminaryLaborCalculator({ onUse, disabled }: { onUse: (cents: number) => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [rates, setRates] = useState<Rates | null>(null);
  const [hours, setHours] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const toggle = async () => {
    if (open) { setOpen(false); return; }
    setOpen(true); setRates(null); setError(""); setLoading(true);
    try {
      const response = await fetch("/api/contractor/autopilot", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load your rates.");
      const settings = data.settings;
      if (!settings || !Number.isSafeInteger(settings.hourlyRateCents) || settings.hourlyRateCents <= 0 ||
        (settings.minimumCalloutFeeCents !== null &&
          (!Number.isSafeInteger(settings.minimumCalloutFeeCents) || settings.minimumCalloutFeeCents < 0))) {
        throw new Error("Set a valid hourly rate in AutoPilot settings first.");
      }
      setRates({ hourlyRateCents: settings.hourlyRateCents, minimumCalloutFeeCents: settings.minimumCalloutFeeCents });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load your rates."); }
    finally { setLoading(false); }
  };
  const value = rates && /^\d{1,4}(?:\.\d{1,2})?$/.test(hours)
    ? calculatePreliminaryLaborCostCents(Number(hours), rates.hourlyRateCents, rates.minimumCalloutFeeCents) : null;
  const usable = value !== null && value <= 1_000_000_000;

  return <section className="mt-4 rounded-lg border p-3">
    <button type="button" disabled={disabled || loading} onClick={() => void toggle()} aria-expanded={open} className="text-sm font-semibold text-rose-700 underline disabled:opacity-50">
      {open ? "Close labor estimate" : "Prepare labor estimate from my rates"}
    </button>
    {open && <div className="mt-2 space-y-2 text-sm">
      <p className="text-slate-600">This manual calculation uses your saved AutoPilot rates. It does not use AI credits or send a quote. Reopen to refresh rates.</p>
      {loading && <p role="status">Loading rates...</p>}
      {error && <p role="alert" className="text-red-700">{error} <Link href="/contractor/settings" className="font-semibold underline">Open contractor settings</Link></p>}
      {rates && <>
        <p>Hourly rate: {money(rates.hourlyRateCents)}{rates.minimumCalloutFeeCents !== null ? ` · minimum callout: ${money(rates.minimumCalloutFeeCents)}` : ""}</p>
        <label className="block">Estimated labor hours
          <input type="number" min="0.01" max="1000" step="0.01" value={hours} onChange={(event) => setHours(event.target.value)} className="mt-1 block w-full rounded border p-2" />
        </label>
        {hours && !usable && <p className="text-red-700">Enter valid hours up to 1,000 and a value no greater than $10,000,000.</p>}
        {usable && <>
          <p>Labor-only preliminary amount: <strong>{money(value)}</strong></p>
          <p className="text-slate-600">Materials, subcontractors, taxes, markup and final scope are not included. Review and adjust before using it as a quoted value.</p>
          <button type="button" disabled={disabled} onClick={() => onUse(value)} className="font-semibold text-rose-700 underline disabled:opacity-50">Use labor amount for planning</button>
        </>}
      </>}
    </div>}
  </section>;
}
