"use client";

import { useEffect, useState } from "react";
import { parseVoiceAdminSettings, type VoiceAdminSettings } from "@/lib/voice-receptionist/admin-settings";

interface CallRecord {
  id: string;
  role: string;
  startedAt: string;
  endedAt: string | null;
  estimatedCostUsdMicros: number | null;
  summary: string | null;
  callbackNumber: string | null;
  callbackReason: string | null;
  humanFollowUpRequested: boolean;
  expiresAt: string;
}

const initialSettings: VoiceAdminSettings = {
  businessInformation: "",
  greeting: "",
  privacyNotice: "",
  maxDurationSeconds: 0,
  monthlyBudgetUsdMicros: 0,
  estimatedRateUsdMicros: 0,
  retentionDays: 0,
};

async function responseJson(response: Response): Promise<Record<string, unknown>> {
  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid server response.");
  const result = body as Record<string, unknown>;
  if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "Request failed.");
  return result;
}

export default function ReceptionistStorageSettings() {
  const [settings, setSettings] = useState(initialSettings);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [totals, setTotals] = useState<{ amount: number | null; recorded: number; count: number } | null>(null);
  const [budget, setBudget] = useState<{ held: number; remaining: number; unresolved: number; exceeded: number } | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);

  async function load(signal?: AbortSignal) {
    const options: RequestInit = { cache: "no-store" };
    if (signal) options.signal = signal;
    const settingsBody = await responseJson(await fetch("/api/admin/voice-receptionist/settings", options));
    if (signal?.aborted) return;
    if (settingsBody.settings === null) {
      setSetupRequired(true);
      setCalls([]);
      setTotals(null);
      setBudget(null);
      setLoaded(true);
      return;
    }
    const saved = settingsBody.settings;
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new Error("Invalid saved voice settings.");
    const { enabled, id, createdAt, updatedAt, ...fields } = saved as Record<string, unknown>;
    void id; void createdAt; void updatedAt;
    if (enabled !== false) throw new Error("Voice settings are not in the required disabled state.");
    const parsed = parseVoiceAdminSettings(fields);
    if (!parsed) throw new Error("Invalid saved voice settings.");
    const callsBody = await responseJson(await fetch("/api/admin/voice-receptionist/calls", options));
    if (signal?.aborted) return;
    if (!Array.isArray(callsBody.calls)) throw new Error("Invalid call history.");
    const total = callsBody.totals;
    if (!total || typeof total !== "object" || Array.isArray(total)) throw new Error("Invalid cost totals.");
    const summary = total as { _sum?: { estimatedCostUsdMicros?: unknown }; _count?: { estimatedCostUsdMicros?: unknown; _all?: unknown } };
    const amount = summary._sum?.estimatedCostUsdMicros;
    const recorded = summary._count?.estimatedCostUsdMicros;
    const count = summary._count?._all;
    if ((amount !== null && (typeof amount !== "number" || !Number.isSafeInteger(amount))) ||
        typeof recorded !== "number" || typeof count !== "number") throw new Error("Invalid cost totals.");
    const ledger = callsBody.budget;
    if (!ledger || typeof ledger !== "object" || Array.isArray(ledger)) throw new Error("Invalid budget totals.");
    const { heldUsdMicros, remainingUsdMicros, unresolvedCount, exceededCount } = ledger as Record<string, unknown>;
    if (
      typeof heldUsdMicros !== "number" || !Number.isSafeInteger(heldUsdMicros) ||
      typeof remainingUsdMicros !== "number" || !Number.isSafeInteger(remainingUsdMicros) ||
      typeof unresolvedCount !== "number" || !Number.isSafeInteger(unresolvedCount) ||
      typeof exceededCount !== "number" || !Number.isSafeInteger(exceededCount)
    ) throw new Error("Invalid budget totals.");
    setSettings(parsed);
    setSetupRequired(false);
    setTotals({ amount, recorded, count });
    setBudget({ held: heldUsdMicros, remaining: remainingUsdMicros, unresolved: unresolvedCount, exceeded: exceededCount });
    setCalls(callsBody.calls as CallRecord[]);
    setLoaded(true);
  }

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load voice settings.");
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, []);

  async function retry() {
    setBusy(true); setError("");
    try { await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load voice settings."); }
    finally { setBusy(false); }
  }

  async function save() {
    const parsed = parseVoiceAdminSettings(settings);
    if (!parsed) {
      setError("Enter all settings and positive whole-number limits. Retention must be 1–365 days.");
      return;
    }
    setBusy(true); setError(""); setStatus("");
    try {
      await responseJson(await fetch("/api/admin/voice-receptionist/settings", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed),
      }));
      await load();
      setStatus("Settings saved for preview. Calls remain disabled and limits are not enforced.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save settings.");
      setLoaded(false);
    } finally { setBusy(false); }
  }

  async function remove(payload: { id: string } | { purgeExpired: true }) {
    if (!window.confirm("Permanently delete the selected call history?")) return;
    setBusy(true); setError(""); setStatus("");
    try {
      const result = await responseJson(await fetch("/api/admin/voice-receptionist/calls", {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      }));
      await load();
      setStatus(`Deleted ${result.deleted} call record(s).`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to delete records.");
      setLoaded(false);
    } finally { setBusy(false); }
  }

  const numberField = (label: string, key: "maxDurationSeconds" | "monthlyBudgetUsdMicros" | "estimatedRateUsdMicros" | "retentionDays") => (
    <label className="block text-sm">{label}
      <input type="number" min="1" value={settings[key] || ""} onChange={(event) => setSettings({ ...settings, [key]: Number(event.target.value) })} className="mt-1 block w-full rounded border p-2" />
    </label>
  );
  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="text-lg font-semibold">Saved preview settings and call history</h2>
      <p className="text-sm text-slate-600">Calls remain disabled. These call limits are not enforced; only use fictional data. Expired records require manual deletion until automatic retention is implemented.</p>
      <label className="block text-sm">Business information<textarea value={settings.businessInformation} maxLength={1000} onChange={(event) => setSettings({ ...settings, businessInformation: event.target.value })} className="mt-1 block w-full rounded border p-2" /></label>
      <label className="block text-sm">Greeting<input value={settings.greeting} maxLength={300} onChange={(event) => setSettings({ ...settings, greeting: event.target.value })} className="mt-1 block w-full rounded border p-2" /></label>
      <label className="block text-sm">Privacy and consent notice<textarea value={settings.privacyNotice} maxLength={1000} onChange={(event) => setSettings({ ...settings, privacyNotice: event.target.value })} className="mt-1 block w-full rounded border p-2" /></label>
      {numberField("Maximum call duration (seconds)", "maxDurationSeconds")}
      {numberField("Monthly budget (USD microdollars)", "monthlyBudgetUsdMicros")}
      {numberField("Estimated combined rate (USD microdollars per minute)", "estimatedRateUsdMicros")}
      {numberField("Retention period (days)", "retentionDays")}
      <button type="button" disabled={busy || !loaded} onClick={() => void save()} className="rounded bg-brand px-4 py-2 text-white disabled:opacity-50">Save preview settings</button>
      <h3 className="font-semibold">Recent unexpired call records</h3>
      {setupRequired && <p className="text-sm">Save preview settings before loading call history.</p>}
      {budget && <p className="text-sm">Preview reservation ledger: ${(budget.held / 1_000_000).toFixed(6)} USD held, ${(budget.remaining / 1_000_000).toFixed(6)} remaining, {budget.unresolved} unresolved. This ledger is not connected to calls.</p>}
      {budget && budget.exceeded > 0 && <p role="alert" className="text-red-700">{budget.exceeded} reservation(s) exceeded their estimated maximum.</p>}
      {totals && <p className="text-sm">This UTC month: {totals.amount === null ? "no cost estimates" : `$${(totals.amount / 1_000_000).toFixed(6)} USD estimated`} for {totals.recorded} of {totals.count} retained records. Deleted and expired records and provider invoices are excluded.</p>}
      {!busy && loaded && !setupRequired && !error && calls.length === 0 && <p className="text-sm">No unexpired records.</p>}
      <ul className="space-y-3">
        {calls.map((call) => (
          <li key={call.id} className="rounded border p-3 text-sm">
            <p>{call.role} · {new Date(call.startedAt).toLocaleString()} · estimated cost: {call.estimatedCostUsdMicros === null ? "unknown" : `$${(call.estimatedCostUsdMicros / 1_000_000).toFixed(6)} USD`}</p>
            {call.summary && <p>Consented summary: {call.summary}</p>}
            {call.callbackNumber && <p>Consented callback: {call.callbackNumber} — {call.callbackReason}</p>}
            {call.humanFollowUpRequested && <p>Human follow-up requested; no notification was sent.</p>}
            <p>Retention until {new Date(call.expiresAt).toLocaleString()}</p>
            <button type="button" disabled={busy || !loaded} onClick={() => void remove({ id: call.id })} className="mt-2 underline disabled:opacity-50">Delete record</button>
          </li>
        ))}
      </ul>
      <button type="button" disabled={busy || !loaded || setupRequired} onClick={() => void remove({ purgeExpired: true })} className="rounded border px-3 py-2 text-sm disabled:opacity-50">Delete expired records</button>
      {!loaded && !busy && <button type="button" onClick={() => void retry()} className="rounded border px-3 py-2 text-sm">Retry loading</button>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {status && <p role="status">{status}</p>}
    </section>
  );
}
