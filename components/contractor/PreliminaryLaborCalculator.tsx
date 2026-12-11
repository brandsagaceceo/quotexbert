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
  const [manualRate, setManualRate] = useState("");
  const [manualMinimum, setManualMinimum] = useState("");
  const [materials, setMaterials] = useState("");
  const [subcontractors, setSubcontractors] = useState("");
  const [other, setOther] = useState("");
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
  const parseAmount = (amount: string): number | null => {
    if (!amount) return 0;
    if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(amount)) return null;
    const [whole, fraction = ""] = amount.split(".");
    return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  };
  const enteredRate = parseAmount(manualRate);
  const enteredMinimum = parseAmount(manualMinimum);
  const effectiveRates = rates ?? (enteredRate !== null && enteredRate > 0 && enteredRate <= 1_000_000_000 &&
    enteredMinimum !== null && enteredMinimum <= 1_000_000_000
    ? { hourlyRateCents: enteredRate, minimumCalloutFeeCents: manualMinimum ? enteredMinimum : null } : null);
  const value = effectiveRates && /^\d{1,4}(?:\.\d{1,2})?$/.test(hours)
    ? calculatePreliminaryLaborCostCents(Number(hours), effectiveRates.hourlyRateCents, effectiveRates.minimumCalloutFeeCents) : null;
  const usable = value !== null && value <= 1_000_000_000;
  const charges = [materials, subcontractors, other].map(parseAmount);
  const subtotal = usable && charges.every((charge) => charge !== null)
    ? value + charges.reduce<number>((sum, charge) => sum + (charge ?? 0), 0) : null;
  const subtotalUsable = subtotal !== null && subtotal <= 1_000_000_000;

  return <section className="mt-4 rounded-lg border p-3">
    <button type="button" disabled={disabled || loading} onClick={() => void toggle()} aria-expanded={open} className="text-sm font-semibold text-rose-700 underline disabled:opacity-50">
      {open ? "Close labor estimate" : "Prepare labor estimate from my rates"}
    </button>
    {open && <div className="mt-2 space-y-2 text-sm">
      <p className="text-slate-600">This manual calculation can use your saved AutoPilot rates or rates you enter yourself. It does not use AI credits or send a quote. Reopen to refresh saved rates.</p>
      {loading && <p role="status">Loading rates...</p>}
      {error && <p role="alert" className="text-red-700">{error} <Link href="/contractor/settings" className="font-semibold underline">Open contractor settings</Link></p>}
      {!loading && !rates && <>
        <p className="text-slate-600">Enter your rates for this calculation. They are not saved to your settings.</p>
        <label className="block">Hourly rate (CAD)
          <input inputMode="decimal" value={manualRate} onChange={(event) => setManualRate(event.target.value)} className="mt-1 block w-full rounded border p-2" />
        </label>
        <label className="block">Minimum callout (optional, CAD)
          <input inputMode="decimal" value={manualMinimum} onChange={(event) => setManualMinimum(event.target.value)} className="mt-1 block w-full rounded border p-2" />
        </label>
        {(manualRate || manualMinimum) && !effectiveRates && <p className="text-red-700">Enter a positive hourly rate and valid amounts with at most two decimal places.</p>}
      </>}
      {effectiveRates && <>
        <p>Hourly rate: {money(effectiveRates.hourlyRateCents)}{effectiveRates.minimumCalloutFeeCents !== null ? ` · minimum callout: ${money(effectiveRates.minimumCalloutFeeCents)}` : ""}</p>
        <label className="block">Estimated labor hours
          <input type="number" min="0.01" max="1000" step="0.01" value={hours} onChange={(event) => setHours(event.target.value)} className="mt-1 block w-full rounded border p-2" />
        </label>
        {hours && !usable && <p className="text-red-700">Enter valid hours up to 1,000 and a value no greater than $10,000,000.</p>}
        {usable && <>
          <p>Labor-only preliminary amount: <strong>{money(value)}</strong></p>
          <p className="text-slate-600">Materials, subcontractors, taxes, markup and final scope are not included. Review and adjust before using it as a quoted value.</p>
          <button type="button" disabled={disabled} onClick={() => onUse(value)} className="font-semibold text-rose-700 underline disabled:opacity-50">Use labor amount for planning</button>
          <div className="space-y-2 border-t pt-2">
            <p>Add optional customer charges below to prepare a broader preliminary subtotal. These are selling amounts, not recorded expenses.</p>
            <label className="block">Materials charge (CAD)
              <input inputMode="decimal" value={materials} onChange={(event) => setMaterials(event.target.value)} className="mt-1 block w-full rounded border p-2" />
            </label>
            <label className="block">Subcontractor charge (CAD)
              <input inputMode="decimal" value={subcontractors} onChange={(event) => setSubcontractors(event.target.value)} className="mt-1 block w-full rounded border p-2" />
            </label>
            <label className="block">Other charge (CAD)
              <input inputMode="decimal" value={other} onChange={(event) => setOther(event.target.value)} className="mt-1 block w-full rounded border p-2" />
            </label>
            {!subtotalUsable && <p className="text-red-700">Enter valid charges with at most two decimal places and a subtotal no greater than $10,000,000.</p>}
            {subtotalUsable && <>
              <p>Preliminary subtotal: <strong>{money(subtotal)}</strong></p>
              <p className="text-slate-600">No tax or markup is added automatically. This does not save expenses or create a quote; record planned costs separately for profit calculations.</p>
              <button type="button" disabled={disabled} onClick={() => onUse(subtotal)} className="font-semibold text-rose-700 underline disabled:opacity-50">Use subtotal for planning</button>
            </>}
          </div>
        </>}
      </>}
    </div>}
  </section>;
}
