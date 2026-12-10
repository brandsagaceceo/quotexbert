"use client";

import { useEffect, useState } from "react";

export function AutoPilotServiceArea() {
  const [available, setAvailable] = useState(false);
  const [cities, setCities] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/contractor/autopilot/service-area", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.status === 503) return;
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.cities) || !data.cities.every((item: unknown) => typeof item === "string")) {
          throw new Error(data.error || "Unable to load service cities.");
        }
        if (!controller.signal.aborted) { setCities(data.cities.join("\n")); setAvailable(true); }
      })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load service cities."); });
    return () => controller.abort();
  }, []);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/contractor/autopilot/service-area", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cities: cities.split("\n").map((city) => city.trim()).filter(Boolean) }),
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.cities) || !data.cities.every((item: unknown) => typeof item === "string")) {
        throw new Error(data.error || "Unable to save service cities.");
      }
      setCities(data.cities.join("\n")); setNotice("Service cities saved. No message was sent.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save service cities."); }
    finally { setBusy(false); }
  };
  if (!available && !error) return null;
  return <section className="rounded-xl border border-slate-200 bg-white p-5">
    <h2 className="font-bold">AutoPilot service cities</h2>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {available && <form onSubmit={save} className="mt-3 space-y-3">
      <p className="text-sm text-slate-600">Enter Ontario cities exactly as they appear on projects, one per line. AutoPilot hands unlisted or unknown locations to you for review; this list does not calculate the radius on your profile.</p>
      <label className="block text-sm">Service cities
        <textarea required disabled={busy} rows={4} value={cities} onChange={(event) => { setCities(event.target.value); setNotice(""); }} className="mt-1 w-full rounded border p-2" />
      </label>
      {notice && <p role="status" className="text-sm text-green-700">{notice}</p>}
      <button disabled={busy} className="rounded bg-rose-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Save service cities</button>
    </form>}
  </section>;
}
