"use client";

import { useState } from "react";
import Link from "next/link";
import SavedProjectTimeline from "@/components/homeowner/SavedProjectTimeline";
import JobChangeOrders from "@/components/JobChangeOrders";
import PrivateProjectCompletion from "@/components/contractor/PrivateProjectCompletion";

type Project = {
  id: string; title: string; description: string; category: string; status: "draft" | "archived";
  completion?: { completionDate: string; confirmedAt: string | null } | null;
};
type Form = Omit<Project, "id">;
const emptyForm = (): Form => ({ title: "", description: "", category: "", status: "draft" });

export function PrivateCustomerProjects({ customerId, financesEnabled = false, changeOrdersEnabled = false, completionsEnabled = false }: {
  customerId: string; financesEnabled?: boolean; changeOrdersEnabled?: boolean; completionsEnabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [form, setForm] = useState<Form>(emptyForm);
  const [editing, setEditing] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [timelineProject, setTimelineProject] = useState<string | null>(null);
  const [changeOrderProject, setChangeOrderProject] = useState<string | null>(null);
  const [completionProject, setCompletionProject] = useState<string | null>(null);
  const url = `/api/contractor/customers/${encodeURIComponent(customerId)}/projects`;

  const load = async () => {
    const response = await fetch(url, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load private projects.");
    if (!Array.isArray(data.projects)) throw new Error("Invalid private projects response.");
    setProjects(data.projects);
    setHasMore(data.hasMore === true);
    setLoaded(true);
  };
  const show = async () => {
    if (busy) return;
    if (open) {
      if (dirty && !window.confirm("Discard your unsaved project changes?")) return;
      setOpen(false); setForm(emptyForm()); setEditing(null); setDirty(false); setError(""); setNotice(""); setTimelineProject(null); setChangeOrderProject(null); setCompletionProject(null);
      return;
    }
    setOpen(true); setLoaded(false); setBusy(true); setError("");
    try { await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load private projects."); }
    finally { setBusy(false); }
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(url, {
        method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, ...(editing ? { projectId: editing } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save the private project.");
      setForm(emptyForm()); setEditing(null); setDirty(false); setNotice("Project saved privately.");
      try { await load(); }
      catch { setLoaded(false); setError("Project saved, but the list could not be refreshed. Close and reopen it."); }
    } catch (cause) {
      setError(`${cause instanceof Error ? cause.message : "Unable to save the private project."} Reload before retrying if the result is uncertain.`);
    } finally { setBusy(false); }
  };
  const change = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((current) => ({ ...current, [key]: value })); setDirty(true); setNotice("");
  };

  return <div className="mt-3 border-t pt-3">
    <button type="button" disabled={busy} onClick={show} className="text-sm font-semibold text-rose-700 underline disabled:opacity-50">
      {open ? "Close private projects" : "Manage private projects"}
    </button>
    {open && <div className="mt-2 space-y-3">
      <p className="text-sm text-slate-600">These projects are private and are not posted to the job board. When available, appointments can be linked from the <Link className="text-rose-700 underline" href="/contractor/appointments">appointment calendar</Link>. Quote documents remain separate.</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-green-700">{notice}</p>}
      {loaded && hasMore && <p className="text-sm text-amber-800">Showing the 100 most recently updated private projects.</p>}
      {loaded && !busy && !projects.length && <p className="text-sm text-slate-600">No private projects found.</p>}
      {loaded && <><ul className="space-y-2">{projects.map((project) => <li key={project.id} className="rounded border p-2 text-sm">
        <p className="font-semibold">{project.title} ({project.completion ? "completed" : project.status === "draft" ? "active" : "archived"})</p>
        {project.completion && <p className="text-green-700">Customer-confirmed completion date: {project.completion.completionDate.slice(0, 10)}</p>}
        <p>{project.category}</p><p className="whitespace-pre-wrap break-words">{project.description}</p>
        {financesEnabled && <Link href={`/contractor/projects/${encodeURIComponent(project.id)}/finances`} className="mr-3 font-semibold text-rose-700 underline">Project finances</Link>}
        <button type="button" className="mr-3 font-semibold text-rose-700 underline" onClick={() => setTimelineProject(timelineProject === project.id ? null : project.id)}>{timelineProject === project.id ? "Hide timeline" : "Private timeline"}</button>
        {changeOrdersEnabled && <button type="button" className="mr-3 font-semibold text-rose-700 underline" onClick={() => setChangeOrderProject(changeOrderProject === project.id ? null : project.id)}>{changeOrderProject === project.id ? "Hide change requests" : "Change requests"}</button>}
        {completionsEnabled && <button type="button" className="mr-3 font-semibold text-rose-700 underline" onClick={() => setCompletionProject(completionProject === project.id ? null : project.id)}>{completionProject === project.id ? "Hide completion history" : "Project completion"}</button>}
        <button type="button" disabled={busy} className="font-semibold text-rose-700 underline" onClick={() => {
          if (dirty && !window.confirm("Discard your unsaved project changes?")) return;
          setForm({ title: project.title, description: project.description, category: project.category, status: project.status });
          setEditing(project.id); setDirty(false); setNotice(""); setError("");
        }}>Edit project</button>
        {timelineProject === project.id && <SavedProjectTimeline projectId={project.id} contractorPrivate />}
        {changeOrdersEnabled && changeOrderProject === project.id && <JobChangeOrders privateProjectId={project.id} />}
        {completionsEnabled && completionProject === project.id && <PrivateProjectCompletion projectId={project.id} />}
      </li>)}</ul>
      <form onSubmit={save} className="space-y-2">
        <h4 className="text-sm font-semibold">{editing ? "Edit private project" : "Add private project"}</h4>
        <fieldset disabled={busy} className="space-y-2">
          <label className="block text-sm">Project title<input required maxLength={120} value={form.title} onChange={(event) => change("title", event.target.value)} className="block w-full rounded border p-2" /></label>
          <label className="block text-sm">Trade or category<input required maxLength={100} value={form.category} onChange={(event) => change("category", event.target.value)} className="block w-full rounded border p-2" /></label>
          <label className="block text-sm">Project description<textarea required maxLength={3000} value={form.description} onChange={(event) => change("description", event.target.value)} className="block w-full rounded border p-2" /></label>
          {editing && <label className="block text-sm">Project status<select value={form.status} onChange={(event) => change("status", event.target.value === "archived" ? "archived" : "draft")} className="block w-full rounded border p-2"><option value="draft">Active</option><option value="archived">Archived</option></select></label>}
        </fieldset>
        <button disabled={busy} className="rounded bg-rose-700 px-3 py-1 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving..." : "Save project"}</button>
        {editing && <button type="button" disabled={busy} className="ml-3 text-sm text-rose-700 underline" onClick={() => {
          if (dirty && !window.confirm("Discard your unsaved project changes?")) return;
          setEditing(null); setForm(emptyForm()); setDirty(false);
        }}>Cancel</button>}
      </form></>}
    </div>}
  </div>;
}
