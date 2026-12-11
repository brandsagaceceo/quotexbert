"use client";

import { useCallback, useEffect, useState } from "react";

type Document = { id: string; title: string; kind: string; occurredOn: string | null; state: string; projectId: string | null };
const labels: Record<string, string> = {
  invoice: "Invoice", receipt: "Receipt", warranty: "Warranty", maintenance: "Maintenance",
  before_photo: "Before photo", progress_photo: "Progress photo", after_photo: "After photo", other: "Other",
};

export default function PropertyDocuments({ propertyId, projects, onlyProjectId, jobId }: { propertyId: string; projects: { id: string; title: string }[]; onlyProjectId?: string; jobId?: string | null }) {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("invoice");
  const [occurredOn, setOccurredOn] = useState("");
  const [projectId, setProjectId] = useState(onlyProjectId || "");
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const base = `/api/homeowner/properties/${encodeURIComponent(propertyId)}/documents`;

  const load = useCallback(async (next?: string) => {
    const query = new URLSearchParams();
    if (onlyProjectId) query.set("projectId", onlyProjectId);
    if (next) query.set("cursor", next);
    const response = await fetch(query.size ? `${base}?${query.toString()}` : base);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load documents.");
    setDocuments((current) => next ? [...current, ...data.documents] : data.documents);
    setCursor(data.nextCursor);
    setLoaded(true);
  }, [base, onlyProjectId]);

  useEffect(() => {
    void load().catch((failure) => setError(failure instanceof Error ? failure.message : "Could not load documents."));
  }, [load]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!file) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const prepared = await fetch(base, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, kind, occurredOn, contentType: file.type, projectId: projectId || null }),
      });
      const data = await prepared.json();
      if (!prepared.ok) throw new Error(data.error || "Could not prepare the document.");
      const response = await fetch(`${base}/${encodeURIComponent(data.document.id)}`, {
        method: "POST", headers: { "Content-Type": file.type }, body: file,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not upload the document.");
      setTitle(""); setOccurredOn(""); setFile(null); setFileKey((current) => current + 1);
      await load();
    } catch (failure) {
      try { await load(); } catch (loadFailure) { console.error("Could not refresh documents", loadFailure); }
      setError(failure instanceof Error ? failure.message : "Could not upload the document.");
    } finally { setBusy(false); }
  };

  const remove = async (document: Document) => {
    if (!confirm(`Remove "${document.title}" and queue storage cleanup? Physical deletion is not immediate.`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`${base}/${encodeURIComponent(document.id)}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not remove the document.");
      await load();
      if (data.cleanupQueued) setNotice("The file was removed from your list and queued for storage cleanup. Physical deletion is not immediate.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not remove the document.");
    } finally { setBusy(false); }
  };

  const share = async (document: Document) => {
    if (!jobId || !confirm(`Share "${document.title}" with the currently assigned contractor? They can download the original.`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/progress-photos`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ documentId: document.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not share the photo.");
      setNotice("The photo is shared with the currently assigned contractor. You can stop sharing from the job's shared photos.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not share the photo.");
    } finally { setBusy(false); }
  };

  return <section className="mt-4 border-t pt-4" aria-label="Private property documents">
    <h3 className="font-semibold">Private documents and photos</h3>
    <p className="mt-1 text-gray-600">These files are private unless you explicitly share a photo with your assigned contractor. Choose real before, progress and after photos, not AI concepts. Labels and dates are not verified. Files stay with this property if a linked project moves.</p>
    <p className="mt-1 text-gray-600">PDF, JPEG, PNG or WebP up to 5 MB. Files are downloaded, not scanned for malware.</p>
    {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-2 text-gray-700">{notice}</p>}
    {!loaded && error && <button type="button" className="mt-2 underline" onClick={() => void load().then(() => setError("")).catch((failure) => setError(failure instanceof Error ? failure.message : "Could not load documents."))}>Retry</button>}
    {loaded && <>
      <ul className="mt-3 space-y-2">
        {documents.map((document) => <li className="rounded border p-2" key={document.id}>
          <p>{document.title} — {labels[document.kind] || document.kind}{document.occurredOn ? ` — ${document.occurredOn}` : ""}</p>
          {document.projectId && <p className="text-gray-600">Project: {projects.find((project) => project.id === document.projectId)?.title || "Previously linked project"}</p>}
          {document.state === "active"
            ? <a className="text-rose-700 underline" href={`${base}/${encodeURIComponent(document.id)}`}>Download</a>
            : <p className="text-gray-600">{document.state === "uploading" ? "Upload not confirmed; remove it or wait for cleanup." : document.state === "deleting" ? "Deletion not confirmed; retry removal." : "Upload not completed."}</p>}
          {jobId && document.state === "active" && ["before_photo", "progress_photo", "after_photo"].includes(document.kind) &&
            <button type="button" disabled={busy} className="ml-3 text-rose-700 underline" onClick={() => void share(document)}>Share with contractor</button>}
          <button type="button" disabled={busy} className="ml-3 text-rose-700 underline" onClick={() => void remove(document)}>Remove</button>
        </li>)}
      </ul>
      {cursor && <button type="button" disabled={busy} className="mt-2 underline" onClick={() => void load(cursor).catch((failure) => setError(failure instanceof Error ? failure.message : "Could not load documents."))}>Load more</button>}
      <form className="mt-4 space-y-2" onSubmit={(event) => void save(event)}>
        <label className="block">Title<input required maxLength={120} className="mt-1 block w-full rounded border p-2" value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label className="block">Type<select className="mt-1 block w-full rounded border p-2" value={kind} onChange={(event) => setKind(event.target.value)}>
          {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label className="block">Date (optional)<input type="date" className="mt-1 block w-full rounded border p-2" value={occurredOn} onChange={(event) => setOccurredOn(event.target.value)} /></label>
        {!onlyProjectId && projects.length > 0 && <label className="block">Project (optional)<select className="mt-1 block w-full rounded border p-2" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
          <option value="">Property only</option>
          {projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
        </select></label>}
        <label className="block">File<input key={fileKey} required type="file" accept=".pdf,image/jpeg,image/png,image/webp" className="mt-1 block w-full" onChange={(event) => setFile(event.target.files?.[0] || null)} /></label>
        <button type="submit" disabled={busy} className="rounded bg-brand px-3 py-2 font-semibold text-white disabled:opacity-50">{busy ? "Working..." : "Save private file"}</button>
      </form>
    </>}
  </section>;
}
