"use client";

import { useState } from "react";

export function CustomerInquiryLinks() {
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const action = async (method: "POST" | "DELETE") => {
    if (busy) return;
    if (method === "DELETE" && !window.confirm("Revoke all unused inquiry links?")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/contractor/customer-inquiry-links", { method, cache: "no-store", headers: { "Content-Type": "application/json" } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to update inquiry links.");
      if (method === "POST") {
        if (typeof data.token !== "string" || !/^[a-f0-9]{64}$/.test(data.token)) throw new Error("Invalid link response.");
        setLink(`${window.location.origin}/customer-inquiry#${data.token}`);
        setNotice("Copy this one-use link now. It expires in 24 hours and cannot be recovered later.");
      } else {
        setLink(""); setNotice("Unused inquiry links were revoked.");
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to update inquiry links."); }
    finally { setBusy(false); }
  };
  return <section className="rounded-xl bg-white p-5 shadow-sm">
    <h2 className="text-lg font-bold">External customer inquiries</h2>
    <p className="mt-1 text-sm text-slate-600">Create a private, one-use link for a customer. Their submission creates an external customer record; no messages are sent. Share it only with the intended customer.</p>
    <div className="mt-3 flex flex-wrap gap-4">
      <button type="button" disabled={busy} onClick={() => action("POST")} className="rounded bg-rose-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Create inquiry link</button>
      <button type="button" disabled={busy} onClick={() => action("DELETE")} className="text-sm font-semibold text-rose-700 underline">Revoke unused links</button>
    </div>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-2 text-sm text-slate-700">{notice}</p>}
    {link && <label className="mt-2 block text-sm">Inquiry link
      <input readOnly value={link} onFocus={(event) => event.currentTarget.select()} className="mt-1 w-full rounded border p-2" />
    </label>}
  </section>;
}
