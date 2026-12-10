"use client";

import { useState } from "react";
import { useAuth } from "@clerk/nextjs";
import Link from "next/link";

export function AttachResultToProject({ ownerId, resultId, kind }: {
  ownerId: string;
  resultId: string;
  kind: "estimate" | "design";
}) {
  const { userId, isLoaded } = useAuth();
  const [projects, setProjects] = useState<{ id: string; title: string }[] | null>(null);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  if (!isLoaded || userId !== ownerId) return null;

  const loadProjects = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/saved-projects");
      const result = await response.json();
      if (!response.ok || !Array.isArray(result.savedProjects)) {
        throw new Error(typeof result.error === "string" ? result.error : "Could not load projects.");
      }
      setProjects(result.savedProjects.filter((project: unknown): project is { id: string; title: string } =>
        !!project && typeof project === "object" &&
        typeof (project as Record<string, unknown>).id === "string" &&
        typeof (project as Record<string, unknown>).title === "string",
      ));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load projects.");
    } finally {
      setBusy(false);
    }
  };

  const attach = async () => {
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/saved-projects", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selected,
          ...(kind === "estimate" ? { attachEstimateId: resultId } : { attachGenerationId: resultId }),
        }),
      });
      const result = await response.json();
      if (!response.ok || result.success !== true) {
        throw new Error(typeof result.error === "string" ? result.error : "Could not attach the result.");
      }
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not attach the result.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 rounded-xl border border-rose-100 bg-rose-50 p-4 text-sm">
      {saved ? (
        <p role="status">Saved to your project. <Link className="font-semibold text-brand underline" href="/homeowner/saved-projects">View Saved Projects</Link></p>
      ) : (
        <>
          <p className="font-semibold text-slate-900">Add this {kind} to an existing project</p>
          <p className="mt-1 text-slate-600">Your project remains private. Existing estimates and designs are not replaced.</p>
          {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
          {projects === null ? (
            <button type="button" disabled={busy} onClick={() => void loadProjects()} className="mt-2 font-semibold text-brand underline disabled:opacity-50">{busy ? "Loading..." : "Choose a project"}</button>
          ) : projects.length === 0 ? (
            <p className="mt-2 text-slate-600">No saved projects yet. Create one in <Link className="font-semibold text-brand underline" href="/homeowner/saved-projects">Saved Projects</Link>.</p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-2">
              <select aria-label="Choose a saved project" value={selected} onChange={(event) => setSelected(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white p-2">
                <option value="">Select a project</option>
                {projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
              </select>
              <button type="button" disabled={!selected || busy} onClick={() => void attach()} className="rounded-lg bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? "Saving..." : `Add ${kind}`}</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
