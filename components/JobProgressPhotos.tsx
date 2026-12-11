"use client";

import { useCallback, useEffect, useState } from "react";

type Photo = { id: string; title: string; kind: string; occurredOn: string | null; createdAt: string };
const labels: Record<string, string> = { before_photo: "Before", progress_photo: "Progress", after_photo: "After" };

export default function JobProgressPhotos({ jobId }: { jobId: string }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [role, setRole] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const base = `/api/jobs/${encodeURIComponent(jobId)}/progress-photos`;

  const load = useCallback(async (next?: string) => {
    const response = await fetch(next ? `${base}?cursor=${encodeURIComponent(next)}` : base);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load shared photos.");
    setPhotos((current) => next ? [...current, ...data.photos] : data.photos);
    setRole(data.role); setCursor(data.nextCursor); setLoaded(true);
  }, [base]);

  useEffect(() => {
    void load().catch((failure) => setError(failure instanceof Error ? failure.message : "Could not load shared photos."));
  }, [load]);

  const unshare = async (photo: Photo) => {
    if (!confirm(`Stop sharing "${photo.title}"? The contractor may already have downloaded a copy.`)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(base, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ documentId: photo.id }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not stop sharing.");
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not stop sharing.");
    } finally { setBusy(false); }
  };

  return <section className="mt-3 rounded border bg-white p-4 text-sm" aria-label="Shared project photos">
    <h3 className="font-semibold">Shared project photos</h3>
    <p className="mt-1 text-gray-600">Only photos explicitly shared by the homeowner appear here. Dates and labels are user-provided. A job change can require sharing again; downloads already saved cannot be recalled.</p>
    {error && <p role="alert" className="mt-2 text-red-700">{error} <button type="button" className="underline" onClick={() => void load().then(() => setError("")).catch((failure) => setError(failure instanceof Error ? failure.message : "Could not load shared photos."))}>Retry</button></p>}
    {loaded && photos.length === 0 && <p className="mt-2 text-gray-600">No photos are currently shared.</p>}
    <ul className="mt-3 grid gap-3 sm:grid-cols-2">
      {photos.map((photo) => <li className="rounded border p-2" key={photo.id}>
        <a href={`${base}/${encodeURIComponent(photo.id)}`}><img src={`${base}/${encodeURIComponent(photo.id)}?variant=thumbnail`} alt={photo.title} loading="lazy" className="max-h-64 w-full rounded object-contain" /></a>
        <p className="mt-2 font-medium">{photo.title}</p>
        <p className="text-gray-600">{labels[photo.kind] || "Photo"} · {photo.occurredOn || "Date not provided"}</p>
        <a className="text-rose-700 underline" href={`${base}/${encodeURIComponent(photo.id)}`}>Download original</a>
        {role === "homeowner" && <button type="button" disabled={busy} className="ml-3 text-rose-700 underline" onClick={() => void unshare(photo)}>Stop sharing</button>}
      </li>)}
    </ul>
    {cursor && <button type="button" disabled={busy} className="mt-2 underline" onClick={() => void load(cursor).catch((failure) => setError(failure instanceof Error ? failure.message : "Could not load shared photos."))}>Load more</button>}
  </section>;
}
