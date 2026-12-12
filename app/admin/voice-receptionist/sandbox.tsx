"use client";

import { useState } from "react";
import {
  classifyReceptionistNavigation,
  estimateReceptionistCallMicros,
  prepareCallSummary,
  parseReceptionistLimits,
  prepareCallbackRequest,
  type ReceptionistRole,
} from "@/lib/voice-receptionist/receptionist";

export default function ReceptionistSandbox() {
  const [role, setRole] = useState<ReceptionistRole>("homeowner");
  const [businessInfo, setBusinessInfo] = useState("");
  const [greeting, setGreeting] = useState("");
  const [message, setMessage] = useState("");
  const [duration, setDuration] = useState("");
  const [rate, setRate] = useState("");
  const [budget, setBudget] = useState("");
  const [number, setNumber] = useState("");
  const [reason, setReason] = useState("");
  const [consent, setConsent] = useState(false);
  const [summary, setSummary] = useState("");
  const [summaryConsent, setSummaryConsent] = useState(false);
  const [followUp, setFollowUp] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");

  function testNavigation() {
    try {
      const intent = classifyReceptionistNavigation(role, message);
      setResult(`Assistant navigation classification: ${intent.contractorIntent || intent.homeownerIntent || "not recognized; human review required"}.`);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to evaluate this example.");
      setResult("");
    }
  }

  function estimateCost() {
    const limits = parseReceptionistLimits({
      maxDurationSeconds: Number(duration),
      monthlyBudgetUsdMicros: Number(budget),
      perMinuteUsdMicros: Number(rate),
    });
    if (!limits) {
      setError("Enter positive whole-number limits; maximum duration is 3,600 seconds.");
      setResult("");
      return;
    }
    const estimate = estimateReceptionistCallMicros(
      limits.maxDurationSeconds,
      limits.perMinuteUsdMicros,
    );
    if (estimate === null) {
      setError("The estimated amount is too large.");
      setResult("");
      return;
    }
    setError("");
    setResult(`Illustrative maximum call cost: $${(estimate / 1_000_000).toFixed(6)} USD. Monthly example budget: $${(limits.monthlyBudgetUsdMicros / 1_000_000).toFixed(6)} USD. No limit is saved or enforced.`);
  }

  function testCallback() {
    try {
      prepareCallbackRequest({ callbackNumber: number, reason }, consent);
      setError("");
      setResult("The fictional callback request is valid. Nothing was saved or sent.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to evaluate this example.");
      setResult("");
    }
  }

  function testSummary() {
    try {
      if (!duration.trim()) throw new Error("Enter a fictional duration in seconds.");
      prepareCallSummary(
        { role, durationSeconds: Number(duration), summary, humanFollowUpRequested: followUp },
        summaryConsent,
      );
      setError("");
      setResult("The fictional call summary is valid. Nothing was saved or sent.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to evaluate this example.");
      setResult("");
    }
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Business information and greeting preview</h2>
        <p className="text-sm text-slate-600">These temporary examples are not saved and will not be used for calls.</p>
        <label className="block text-sm">Business information<textarea value={businessInfo} maxLength={1000} onChange={(event) => setBusinessInfo(event.target.value)} className="mt-1 block w-full rounded border p-2" /></label>
        <label className="block text-sm">Greeting<input value={greeting} maxLength={300} onChange={(event) => setGreeting(event.target.value)} className="mt-1 block w-full rounded border p-2" /></label>
        {greeting.trim() && <p className="text-sm">Preview: {greeting}</p>}
      </section>
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Test existing assistant navigation</h2>
        <label className="block text-sm">Caller type
          <select value={role} onChange={(event) => setRole(event.target.value === "contractor" ? "contractor" : "homeowner")} className="ml-2 rounded border p-2">
            <option value="homeowner">Homeowner</option>
            <option value="contractor">Contractor</option>
          </select>
        </label>
        <label className="block text-sm">Fictional request
          <input value={message} maxLength={1200} onChange={(event) => setMessage(event.target.value)} className="mt-1 block w-full rounded border p-2" />
        </label>
        <button type="button" onClick={testNavigation} className="rounded bg-brand px-4 py-2 text-white">Check guidance classification</button>
      </section>
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Test callback consent</h2>
        <p className="text-sm text-slate-600">This only validates a fictional request in your browser. It cannot notify staff or schedule a callback.</p>
        <label className="block text-sm">Fictional international number<input value={number} maxLength={16} onChange={(event) => setNumber(event.target.value)} className="ml-2 rounded border p-2" /></label>
        <label className="block text-sm">Fictional reason<input value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} className="mt-1 block w-full rounded border p-2" /></label>
        <label className="block text-sm"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> Caller explicitly consented to a callback</label>
        <button type="button" onClick={testCallback} className="rounded bg-brand px-4 py-2 text-white">Validate example</button>
      </section>
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Test a call summary</h2>
        <p className="text-sm text-slate-600">Use the fictional duration below and do not enter real names, contact details or call content.</p>
        <label className="block text-sm">Fictional summary<textarea value={summary} maxLength={1000} onChange={(event) => setSummary(event.target.value)} className="mt-1 block w-full rounded border p-2" /></label>
        <label className="block text-sm"><input type="checkbox" checked={followUp} onChange={(event) => setFollowUp(event.target.checked)} /> Human follow-up requested</label>
        <label className="block text-sm"><input type="checkbox" checked={summaryConsent} onChange={(event) => setSummaryConsent(event.target.checked)} /> Caller explicitly consented to a retained summary</label>
        <button type="button" onClick={testSummary} className="rounded bg-brand px-4 py-2 text-white">Validate example</button>
      </section>
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Illustrative cost and limits</h2>
        <p className="text-sm text-slate-600">Enter your own combined rate. Provider, AI, number, taxes and exchange costs are not automatically included.</p>
        <label className="block text-sm">Maximum call duration (seconds)<input type="number" value={duration} onChange={(event) => setDuration(event.target.value)} className="ml-2 rounded border p-2" /></label>
        <label className="block text-sm">Combined rate (USD microdollars per minute)<input type="number" value={rate} onChange={(event) => setRate(event.target.value)} className="ml-2 rounded border p-2" /></label>
        <label className="block text-sm">Monthly budget (USD microdollars)<input type="number" value={budget} onChange={(event) => setBudget(event.target.value)} className="ml-2 rounded border p-2" /></label>
        <button type="button" onClick={estimateCost} className="rounded bg-brand px-4 py-2 text-white">Calculate example</button>
      </section>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {result && <p role="status" className="rounded bg-slate-100 p-4 text-slate-800">{result}</p>}
    </div>
  );
}
