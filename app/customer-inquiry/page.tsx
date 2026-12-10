"use client";

import { useEffect, useState } from "react";
import { INQUIRY_CONSENT_TEXT, INQUIRY_CONSENT_VERSION, INQUIRY_TIMEFRAMES } from "@/lib/contractor-crm/inquiries";

export default function CustomerInquiryPage() {
  const [token, setToken] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [trade, setTrade] = useState("");
  const [city, setCity] = useState("");
  const [timeframe, setTimeframe] = useState("");
  const [website, setWebsite] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const fragment = window.location.hash.slice(1);
    if (/^[a-f0-9]{64}$/.test(fragment)) setToken(fragment);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/customer-inquiries", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, name, email, phone, message, trade, city, timeframe, website, consent, consentVersion: INQUIRY_CONSENT_VERSION }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to submit the inquiry.");
      setToken(""); setDone(true);
    } catch (cause) {
      setError(`${cause instanceof Error ? cause.message : "Unable to submit the inquiry."} If the result is uncertain, contact the contractor separately.`);
    } finally { setBusy(false); }
  };

  return <main className="mx-auto max-w-xl px-4 py-10">
    <h1 className="text-2xl font-bold">Send a customer inquiry</h1>
    {done ? <p role="status" className="mt-4">Your inquiry was submitted. No automatic confirmation is sent; contact the contractor separately if needed.</p>
      : !token ? <p className="mt-4">Open the one-use link provided by your contractor. The link cannot be recovered after reloading this page.</p>
      : <form onSubmit={submit} className="mt-4 space-y-4">
        <p className="text-sm text-slate-600">Your details and message will be saved in the contractor&apos;s private customer records. Provide an email or phone number so they can contact you.</p>
        <label className="block text-sm">Name<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} className="mt-1 w-full rounded border p-2" /></label>
        <label className="block text-sm">Email<input type="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1 w-full rounded border p-2" /></label>
        <label className="block text-sm">Phone<input type="tel" maxLength={40} value={phone} onChange={(event) => setPhone(event.target.value)} className="mt-1 w-full rounded border p-2" /></label>
        <label className="block text-sm">Trade or service needed (optional)<input maxLength={120} value={trade} onChange={(event) => setTrade(event.target.value)} className="mt-1 w-full rounded border p-2" /></label>
        <label className="block text-sm">Project municipality (optional)<input maxLength={120} value={city} onChange={(event) => setCity(event.target.value)} className="mt-1 w-full rounded border p-2" /></label>
        <label className="block text-sm">Preferred timing (optional)
          <select value={timeframe} onChange={(event) => setTimeframe(event.target.value)} className="mt-1 w-full rounded border p-2">
            <option value="">Choose if known</option>
            {INQUIRY_TIMEFRAMES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="block text-sm">Inquiry<textarea required maxLength={5000} value={message} onChange={(event) => setMessage(event.target.value)} className="mt-1 w-full rounded border p-2" /></label>
        <label className="hidden" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} /></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={consent} onChange={(event) => setConsent(event.target.checked)} />{INQUIRY_CONSENT_TEXT}</label>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button disabled={busy} className="rounded bg-rose-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? "Sending..." : "Submit inquiry"}</button>
      </form>}
  </main>;
}
