"use client";

import { useCallback, useEffect, useState } from "react";
import SavedProjectTimeline from "@/components/homeowner/SavedProjectTimeline";

export default function JobProjectTimeline({ jobId }: { jobId: string }) {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = `/api/jobs/${encodeURIComponent(jobId)}/project-timeline`;

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch(url);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load the timeline.");
      setProjectId(data.projectId); setLoaded(true);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not load the timeline."); }
  }, [url]);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    if (!confirm("Create a private saved project linked to this job? Job photos are not copied. You can later organize it by property.")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not create the project.");
      setProjectId(data.projectId);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not create the project."); }
    finally { setBusy(false); }
  };
  return <section aria-label="Job project timeline" className="rounded-xl border bg-white p-4">
    <h3 className="font-semibold">Project timeline</h3>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {!loaded && error && <button type="button" className="mt-2 text-sm underline" onClick={() => void load()}>Retry</button>}
    {loaded && !projectId && <div className="mt-2 text-sm">
      <p>This job does not have a saved project. Create one to track private milestones and optionally share individual milestones with your assigned contractor when available.</p>
      <button type="button" disabled={busy} className="mt-2 font-semibold text-rose-700 underline" onClick={() => void create()}>{busy ? "Creating..." : "Create project timeline"}</button>
    </div>}
    {projectId && <SavedProjectTimeline projectId={projectId} jobId={jobId} />}
  </section>;
}
