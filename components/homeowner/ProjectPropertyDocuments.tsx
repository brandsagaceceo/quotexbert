"use client";

import { useEffect, useState } from "react";
import PropertyDocuments from "@/components/homeowner/PropertyDocuments";
import PropertyHistory from "@/components/homeowner/PropertyHistory";

type Property = {
  id: string; name: string;
  projects: { projectId: string; project: { title: string; postedAsLead: { status: string; completedAt: string | null; homeownerConfirmedAt: string | null } | null } }[];
};

export default function ProjectPropertyDocuments({ project }: { project: { id: string; title: string; postedAsLeadId?: string | null } }) {
  const [property, setProperty] = useState<Property | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    let active = true;
    setLoaded(false); setError(""); setProperty(null);
    void fetch("/api/homeowner/properties").then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load property details.");
      if (active) {
        setProperty((data.properties as Property[]).find((item) => item.projects.some((link) => link.projectId === project.id)) || null);
        setLoaded(true);
      }
    }).catch((failure) => {
      if (active) setError(failure instanceof Error ? failure.message : "Could not load property details.");
    });
    return () => { active = false; };
  }, [project.id, attempt]);

  if (error) return <div role="alert" className="mt-4 text-sm text-red-700">{error} <button type="button" className="underline" onClick={() => setAttempt((value) => value + 1)}>Retry</button></div>;
  if (!loaded) return <p className="mt-4 text-sm text-gray-600">Loading property...</p>;
  if (!property) return <p className="mt-4 text-sm text-gray-600">Assign this project to a property in the property organizer before adding private files.</p>;
  return <div className="mt-4 text-sm">
    <p>Property: {property.name}</p>
    <button type="button" className="mt-2 text-rose-700 underline" onClick={() => setShowHistory((value) => !value)}>{showHistory ? "Hide project history" : "View project history"}</button>
    {showHistory && <PropertyHistory
      propertyId={property.id}
      onlyProjectId={project.id}
      confirmedCompletions={property.projects.filter((item) => item.projectId === project.id).flatMap((item) =>
        item.project.postedAsLead?.status === "completed" &&
        item.project.postedAsLead.homeownerConfirmedAt &&
        item.project.postedAsLead.completedAt
          ? [{ id: item.projectId, title: item.project.title, completedAt: item.project.postedAsLead.completedAt }]
          : [])}
    />}
    <PropertyDocuments propertyId={property.id} projects={[project]} onlyProjectId={project.id} jobId={project.postedAsLeadId ?? null} />
  </div>;
}
