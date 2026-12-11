"use client";

import { useCallback, useEffect, useState } from "react";
import PropertyHistory from "@/components/homeowner/PropertyHistory";
import PropertyDocuments from "@/components/homeowner/PropertyDocuments";

type Property = {
  id: string; name: string; address: string; notes: string;
  projects: { projectId: string; project: { title: string; postedAsLead: { status: string; completedAt: string | null; homeownerConfirmedAt: string | null } | null } }[];
};
type Draft = { id: string | null; name: string; address: string; notes: string };
const emptyDraft: Draft = { id: null, name: "", address: "", notes: "" };

export default function PropertyOrganizer({ projects }: { projects: { id: string; title: string }[] }) {
  const [properties, setProperties] = useState<Property[]>([]);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [historyProperty, setHistoryProperty] = useState<string | null>(null);
  const [documentsProperty, setDocumentsProperty] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/homeowner/properties");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load properties.");
      setProperties(data.properties);
      setLoaded(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load properties.");
    } finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const change = async (method: "POST" | "PATCH" | "DELETE", body: object) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/homeowner/properties", {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update properties.");
      await load();
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update properties.");
      return false;
    } finally { setBusy(false); }
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (await change(draft.id ? "PATCH" : "POST", draft.id ? { ...draft, action: "edit" } : draft))
      setDraft(emptyDraft);
  };
  const remove = async (property: Property) => {
    if (!confirm(`Delete "${property.name}" and its history records? Projects will remain saved but will no longer be linked to this property. Remove any documents first.`)) return;
    if (await change("DELETE", { id: property.id }) && draft.id === property.id) setDraft(emptyDraft);
  };
  const exportProperty = async (property: Property) => {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/homeowner/properties/${encodeURIComponent(property.id)}/export`);
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Could not export the property summary.");
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      try {
        const link = document.createElement("a");
        link.href = objectUrl; link.download = "quotexbert-property-summary.json"; document.body.appendChild(link);
        link.click(); link.remove();
      } finally { window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000); }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not export the property summary.");
    } finally { setBusy(false); }
  };

  return (
    <section className="mb-6 rounded-xl border border-gray-200 bg-white p-4 sm:p-6" aria-label="Private property organizer">
      <h2 className="text-lg font-semibold">Private property organizer</h2>
      <p className="mt-1 text-sm text-gray-600">Group your saved projects by property. Property details and links stay private to your homeowner account.</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {!loaded && error && <button type="button" disabled={busy} onClick={() => void load()} className="mt-2 text-sm text-rose-700 underline">Retry</button>}
      {loaded && <>
        <ul className="mt-3 space-y-2">
          {properties.map((property) => <li key={property.id} className="rounded border border-gray-200 p-3 text-sm">
            <p className="font-semibold">{property.name}</p>
            {property.address && <p className="whitespace-pre-wrap">{property.address}</p>}
            {property.notes && <p className="whitespace-pre-wrap">{property.notes}</p>}
            <p className="mt-1 text-gray-600">Projects: {projects.filter((project) => property.projects.some((item) => item.projectId === project.id)).map((project) => project.title).join(", ") || "None linked"}</p>
            <div className="mt-2 flex flex-wrap gap-4">
              <button type="button" disabled={busy} className="text-rose-700 underline" onClick={() => setDraft({ id: property.id, name: property.name, address: property.address, notes: property.notes })}>Edit</button>
              <button type="button" disabled={busy} className="text-rose-700 underline" onClick={() => void remove(property)}>Delete</button>
              <button type="button" disabled={busy} className="text-rose-700 underline" onClick={() => setHistoryProperty(historyProperty === property.id ? null : property.id)}>{historyProperty === property.id ? "Hide history" : "Property history"}</button>
              <button type="button" disabled={busy} className="text-rose-700 underline" onClick={() => setDocumentsProperty(documentsProperty === property.id ? null : property.id)}>{documentsProperty === property.id ? "Hide documents" : "Private documents and photos"}</button>
              <button type="button" disabled={busy} className="text-rose-700 underline" onClick={() => void exportProperty(property)}>Export summary (JSON)</button>
            </div>
            <p className="mt-1 text-gray-600">The summary contains private information but not file contents, photographs, quotes, appointments or messages. It is not a complete backup.</p>
            {historyProperty === property.id && <PropertyHistory
              propertyId={property.id}
              projects={projects.filter((project) => property.projects.some((item) => item.projectId === project.id))}
              confirmedCompletions={property.projects.flatMap((item) =>
                item.project.postedAsLead?.status === "completed" &&
                item.project.postedAsLead.homeownerConfirmedAt &&
                item.project.postedAsLead.completedAt
                  ? [{ id: item.projectId, title: item.project.title, completedAt: item.project.postedAsLead.completedAt }]
                  : [])}
            />}
            {documentsProperty === property.id && <PropertyDocuments propertyId={property.id} projects={projects.filter((project) => property.projects.some((item) => item.projectId === project.id))} />}
          </li>)}
        </ul>
        <form className="mt-4 space-y-3" onSubmit={save}>
          <h3 className="text-sm font-semibold">{draft.id ? "Edit property" : "Add property"}</h3>
          <label className="block text-sm">Property name
            <input required maxLength={120} className="mt-1 w-full rounded border p-2" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          </label>
          <label className="block text-sm">Address (optional)
            <input maxLength={300} className="mt-1 w-full rounded border p-2" value={draft.address} onChange={(event) => setDraft({ ...draft, address: event.target.value })} />
          </label>
          <label className="block text-sm">Property notes (optional)
            <textarea maxLength={2000} className="mt-1 w-full rounded border p-2" value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} />
          </label>
          <div className="flex gap-3">
            <button type="submit" disabled={busy} className="rounded bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Working..." : "Save property"}</button>
            {draft.id && <button type="button" disabled={busy} className="text-sm underline" onClick={() => setDraft(emptyDraft)}>Cancel edit</button>}
          </div>
        </form>
        {projects.length > 0 && <div className="mt-5 border-t pt-4">
          <h3 className="text-sm font-semibold">Organize saved projects</h3>
          {projects.map((project) => {
            const propertyId = properties.find((property) => property.projects.some((item) => item.projectId === project.id))?.id || "";
            return <label key={project.id} className="mt-2 block text-sm">{project.title}
              <select aria-label={`Property for ${project.title}`} disabled={busy} className="mt-1 block w-full rounded border p-2" value={propertyId}
                onChange={(event) => void change("PATCH", { action: "assign", projectId: project.id, propertyId: event.target.value || null })}>
                <option value="">No property</option>
                {properties.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}
              </select>
            </label>;
          })}
        </div>}
      </>}
    </section>
  );
}
