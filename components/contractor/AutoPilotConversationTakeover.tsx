"use client";

import { useEffect, useState } from "react";

export function AutoPilotConversationTakeover({ conversationId }: { conversationId: string }) {
  const [paused, setPaused] = useState<boolean | null>(null);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setAvailable(false); setPaused(null); setError("");
    fetch(`/api/conversations/${encodeURIComponent(conversationId)}/autopilot-pause`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.status === 503) return;
        const data = await response.json();
        if (!response.ok || typeof data.paused !== "boolean") throw new Error(data.error || "Unable to load takeover status.");
        if (!controller.signal.aborted) { setPaused(data.paused); setAvailable(true); }
      })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load takeover status."); });
    return () => controller.abort();
  }, [conversationId]);

  const toggle = async () => {
    if (paused === null || busy) return;
    if (paused && !window.confirm("Allow AutoPilot for this conversation again? Your global AutoPilot settings and spending controls still apply.")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/conversations/${encodeURIComponent(conversationId)}/autopilot-pause`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ paused: !paused }),
      });
      const data = await response.json();
      if (!response.ok || typeof data.paused !== "boolean") throw new Error(data.error || "Unable to update takeover status.");
      setPaused(data.paused);
    } catch (cause) { setError(`${cause instanceof Error ? cause.message : "Unable to update takeover status."} Reload before retrying if the result is uncertain.`); }
    finally { setBusy(false); }
  };
  if (!available && !error) return null;
  return <section className="mb-3 rounded border border-slate-200 bg-white p-3 text-sm">
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {available && <>
      <p>{paused ? "Manual takeover is on for this conversation. AutoPilot will not draft or reply here." : "This conversation follows your global AutoPilot settings. Automatic replies and AI spending remain subject to those settings."}</p>
      <button type="button" disabled={busy} onClick={toggle} className="mt-2 font-semibold text-rose-700 underline disabled:opacity-50">
        {paused ? "Allow AutoPilot again" : "Take over this conversation"}
      </button>
      <p className="mt-1 text-xs text-slate-600">A response already committed before takeover may still appear. No message is sent by this control.</p>
    </>}
  </section>;
}
