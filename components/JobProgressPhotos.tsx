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
  const [canUpload, setCanUpload] = useState(false);
  const [canManageUploads, setCanManageUploads] = useState(false);
  const [uploadAllowed, setUploadAllowed] = useState(false);
  const [uploadAvailable, setUploadAvailable] = useState(false);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("progress_photo");
  const [occurredOn, setOccurredOn] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [notice, setNotice] = useState("");
  const base = `/api/jobs/${encodeURIComponent(jobId)}/progress-photos`;

  const load = useCallback(async (next?: string) => {
    const response = await fetch(next ? `${base}?cursor=${encodeURIComponent(next)}` : base);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load shared photos.");
    setPhotos((current) => next ? [...current, ...data.photos] : data.photos);
    setRole(data.role); setCursor(data.nextCursor); setCanUpload(data.canUpload);
    setCanManageUploads(data.canManageUploads); setUploadAllowed(data.uploadAllowed); setUploadAvailable(data.uploadAvailable); setLoaded(true);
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

  const changePermission = async () => {
    const message = uploadAllowed
      ? "Revoke permission for new contractor uploads? Existing photos remain in your private files."
      : "Allow the currently assigned contractor to add photos to this property's private project files? They will be shared with you.";
    if (!confirm(message)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`${base}/upload-permission`, { method: uploadAllowed ? "DELETE" : "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not change upload permission.");
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not change upload permission.");
    } finally { setBusy(false); }
  };

  const upload = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!file) return;
    setBusy(true); setError(""); setNotice("");
    let prepared = false;
    try {
      const response = await fetch(`${base}/uploads`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, kind, occurredOn, contentType: file.type }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not prepare the photo.");
      prepared = true;
      const uploaded = await fetch(`${base}/uploads/${encodeURIComponent(data.document.id)}`, {
        method: "POST", headers: { "Content-Type": file.type }, body: file,
      });
      const result = await uploaded.json();
      if (!uploaded.ok) throw new Error(result.error || "Could not upload the photo.");
      setTitle(""); setOccurredOn(""); setFile(null); setFileKey((value) => value + 1);
      setNotice("The original photo was added to the homeowner's private project files and shared here.");
      await load();
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "Could not upload the photo.";
      setError(prepared ? `${message} The homeowner can review or remove the unfinished entry in private project files before you retry.` : message);
    } finally { setBusy(false); }
  };

  return <section className="mt-3 rounded border bg-white p-4 text-sm" aria-label="Shared project photos">
    <h3 className="font-semibold">Shared project photos</h3>
    <p className="mt-1 text-gray-600">These photos are shared by the homeowner or added by the assigned contractor with the homeowner's permission. Dates and labels are user-provided. A job change can require sharing again; downloads already saved cannot be recalled.</p>
    {error && <p role="alert" className="mt-2 text-red-700">{error} <button type="button" className="underline" onClick={() => void load().then(() => setError("")).catch((failure) => setError(failure instanceof Error ? failure.message : "Could not load shared photos."))}>Retry</button></p>}
    {notice && <p role="status" className="mt-2 text-gray-700">{notice}</p>}
    {canManageUploads && <div className="mt-3">
      <p className="text-gray-600">Contractor uploads: {uploadAllowed ? "allowed for this job version" : "not allowed"}.</p>
      <button type="button" disabled={busy} className="text-rose-700 underline" onClick={() => void changePermission()}>{uploadAllowed ? "Revoke contractor uploads" : "Allow contractor uploads"}</button>
    </div>}
    {role === "contractor" && uploadAvailable && !canUpload && <p className="mt-2 text-gray-600">The homeowner must permit uploads for the current active job before you can add photos.</p>}
    {canUpload && <form className="mt-3 space-y-2 border-t pt-3" onSubmit={(event) => void upload(event)}>
      <p className="text-gray-600">Add a real photo, not an AI concept. It will be stored in the homeowner's private project files. JPEG, PNG or WebP up to 5 MB.</p>
      <label className="block">Photo title<input required maxLength={120} className="mt-1 block w-full rounded border p-2" value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="block">Photo type<select className="mt-1 block w-full rounded border p-2" value={kind} onChange={(event) => setKind(event.target.value)}>
        <option value="before_photo">Before</option><option value="progress_photo">Progress</option><option value="after_photo">After</option>
      </select></label>
      <label className="block">Photo date (optional)<input type="date" className="mt-1 block w-full rounded border p-2" value={occurredOn} onChange={(event) => setOccurredOn(event.target.value)} /></label>
      <label className="block">Photo file<input key={fileKey} required type="file" accept="image/jpeg,image/png,image/webp" className="mt-1 block w-full" onChange={(event) => setFile(event.target.files?.[0] || null)} /></label>
      <button type="submit" disabled={busy} className="rounded bg-brand px-3 py-2 font-semibold text-white disabled:opacity-50">{busy ? "Working..." : "Add shared photo"}</button>
    </form>}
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
