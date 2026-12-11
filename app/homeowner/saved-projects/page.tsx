// /homeowner/saved-projects — Private saved project drafts for homeowners
"use client";

import { useState, useEffect } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Plus, Sparkles, BookOpen, Upload, Trash2, ExternalLink, Pencil } from "lucide-react";
import { CANADIAN_POSTAL_CODE_REGEX } from "@/lib/validation/schemas";
import BlogProductRecommendations from "@/components/BlogProductRecommendations";
import { getRecommendationCategory } from "@/lib/inspiration/recommendation-category";
import { PrivatePhotoThumbnail } from "@/components/PrivatePhotoThumbnail";
import SavedProjectTimeline from "@/components/homeowner/SavedProjectTimeline";
import PropertyOrganizer from "@/components/homeowner/PropertyOrganizer";
import ProjectPropertyDocuments from "@/components/homeowner/ProjectPropertyDocuments";
import SavedProjectJobOverview from "@/components/homeowner/SavedProjectJobOverview";

interface SavedProject {
  id: string;
  title: string;
  description: string;
  category: string;
  city: string | null;
  province: string | null;
  zipCode: string | null;
  location: string | null;
  budget: string | null;
  photos: string | null;
  visualizerImages: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  postedAsLeadId: string | null;
  postedAsLead: {
    id: string;
    title: string;
    status: string;
  } | null;
}

interface ProjectEdit {
  id: string;
  title: string;
  description: string;
  city: string;
  province: string;
  zipCode: string;
}

function parseProjectImageUrls(value: string | null | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(value || "[]");
    return Array.isArray(parsed)
      ? parsed.filter((url): url is string => typeof url === "string")
      : [];
  } catch {
    return [];
  }
}

export default function SavedProjectsPage() {
  const { authUser: user, isSignedIn, authLoading } = useAuth();
  const router = useRouter();
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [editing, setEditing] = useState<ProjectEdit | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [recommendationProject, setRecommendationProject] = useState<string | null>(null);
  const [timelineProject, setTimelineProject] = useState<string | null>(null);
  const [showProperties, setShowProperties] = useState(false);
  const [activityProject, setActivityProject] = useState<string | null>(null);
  const [documentsProject, setDocumentsProject] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!isSignedIn) {
      router.push("/sign-in");
      return;
    }
    if (user && user.role !== "homeowner") {
      router.push("/");
      return;
    }
    if (user) fetchProjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isSignedIn, authLoading]);

  const fetchProjects = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetch("/api/saved-projects");
      const data = await res.json();
      if (res.ok && data.success) {
        setProjects(data.savedProjects || []);
      } else {
        setLoadError(data.error || "Failed to load saved projects.");
      }
    } catch (error) {
      console.error("Error loading saved projects:", error);
      setLoadError("Network error loading projects.");
    } finally {
      setLoading(false);
    }
  };

  const handlePublish = async (project: SavedProject) => {
    setError("");
    setMessage("");

    const city = project.city || project.location?.split(",")[0]?.trim() || "";
    const province = project.province || project.location?.split(",")[1]?.trim() || "";

    if (!city || !province) {
      setError(`"${project.title}" is missing city/province. Edit the project first, then publish.`);
      return;
    }

    let photos: string[] = [];
    try {
      const parsedPhotos: unknown = JSON.parse(project.photos || "[]");
      if (
        !Array.isArray(parsedPhotos) ||
        !parsedPhotos.every((photo): photo is string => typeof photo === "string")
      ) {
        setError("This project has an invalid photo list. Edit the project before publishing.");
        return;
      }
      photos = parsedPhotos;
    } catch {
      setError("This project has an invalid photo list. Edit the project before publishing.");
      return;
    }
    if (
      photos.length > 0 &&
      !confirm(
        `Share all ${photos.length} attached photo(s) with contractors when posting "${project.title}"?`,
      )
    ) {
      return;
    }

    setPublishing(project.id);
    try {
      const res = await fetch(`/api/saved-projects/${project.id}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photos }),
      });
      const data = await res.json();

      if (res.ok && data.success) {
        // Track Lead event in Meta Pixel (Requirement 3)
        try {
          const { trackLead } = await import("@/lib/metaPixel");
          trackLead(project.budget || "$5,000", project.category, data.lead?.id || project.id);
        } catch (trackErr) {
          console.error("Meta Pixel Lead tracking failed on publishing from SavedProjects page handler:", trackErr);
        }

        if (data.alreadyPublished) {
          setMessage(`"${project.title}" is already live on the job board.`);
        } else {
          setMessage(`"${project.title}" has been posted! Contractors will be notified.`);
        }
        await fetchProjects();
      } else {
        setError(data.error || "Failed to publish project.");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setPublishing(null);
    }
  };

  const handleDelete = async (project: SavedProject) => {
    if (!confirm(`Delete "${project.title}" and its timeline milestones? This cannot be undone.`)) return;

    setDeleting(project.id);
    setError("");
    try {
      const res = await fetch(`/api/saved-projects/${project.id}`, { method: "DELETE" });
      if (res.ok) {
        setProjects((prev) => prev.filter((p) => p.id !== project.id));
      } else {
        const data = await res.json();
        setError(data.error || "Failed to delete project.");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setDeleting(null);
    }
  };

  const startEditing = (project: SavedProject) => {
    setError("");
    setMessage("");
    setEditing({
      id: project.id,
      title: project.title,
      description: project.description,
      city: project.city || project.location?.split(",")[0]?.trim() || "",
      province: project.province || project.location?.split(",")[1]?.trim() || "",
      zipCode: project.zipCode || "",
    });
  };

  const handleSaveEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const title = editing.title.trim();
    const description = editing.description.trim();
    const zipCode = editing.zipCode.trim().toUpperCase();
    if (!title || !description) {
      setError("A title and description are required.");
      return;
    }
    if (zipCode && !CANADIAN_POSTAL_CODE_REGEX.test(zipCode)) {
      setError("Please enter a valid postal code like L1B 1E4.");
      return;
    }
    setSavingEdit(true);
    setError("");
    try {
      const res = await fetch(`/api/saved-projects/${encodeURIComponent(editing.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title, description,
          city: editing.city.trim() || null,
          province: editing.province.trim() || null,
          zipCode: zipCode || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.savedProject) {
        setError(data.error || "Failed to update project.");
        return;
      }
      setProjects((previous) => previous.map((project) =>
        project.id === editing.id ? data.savedProject : project
      ));
      setEditing(null);
      setMessage("Project updated.");
    } catch (error) {
      console.error("Error updating saved project:", error);
      setError("Could not update the project. Please try again.");
    } finally {
      setSavingEdit(false);
    }
  };

  const displayLocation = (p: SavedProject) => {
    if (p.city && p.province) return `${p.city}, ${p.province}`;
    if (p.city) return p.city;
    if (p.location) return p.location;
    return null;
  };

  const statusBadge = (status: string) => {
    if (status === "posted") return <span className="inline-flex items-center gap-1 text-xs font-semibold bg-green-100 text-green-800 px-2.5 py-0.5 rounded-full">Live on Job Board</span>;
    if (status === "archived") return <span className="inline-flex items-center gap-1 text-xs font-semibold bg-gray-100 text-gray-600 px-2.5 py-0.5 rounded-full">Archived</span>;
    return <span className="inline-flex items-center gap-1 text-xs font-semibold bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full">Draft</span>;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">My Saved Projects</h1>
            <p className="text-sm text-gray-500 mt-1">Drafts saved privately to your profile. Post to the job board when ready.</p>
          </div>
          <Link
            href="/create-lead"
            className="inline-flex items-center gap-2 bg-brand text-white px-4 py-2 rounded-lg font-semibold text-sm hover:bg-brand-dark transition-colors"
          >
            <Plus className="w-4 h-4" />
            New Project
          </Link>
        </div>

        <button type="button" className="mb-4 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-rose-700 shadow-sm"
          onClick={() => setShowProperties((current) => !current)}>
          {showProperties ? "Hide property organizer" : "Organize by property"}
        </button>
        {showProperties && <PropertyOrganizer projects={projects} />}

        {/* Messages */}
        {message && (
          <div className="mb-4 p-4 bg-green-50 border border-green-200 text-green-800 rounded-xl text-sm font-medium">
            {message}
          </div>
        )}
        {error && (
          <div role="alert" className="mb-4 p-4 bg-red-50 border border-red-200 text-red-800 rounded-xl text-sm font-medium">
            {error}
          </div>
        )}
        {loadError && (
          <div role="alert" className="mb-4 p-4 bg-red-50 border border-red-200 text-red-800 rounded-xl text-sm font-medium">
            <p>{loadError}</p>
            <button type="button" onClick={fetchProjects} className="mt-2 font-semibold underline">
              Retry
            </button>
          </div>
        )}

        {/* Empty state */}
        {projects.length === 0 ? (
          !loadError && <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center">
            <BookOpen className="w-12 h-12 text-gray-300 mx-auto mb-4" />
            <h2 className="text-lg font-semibold text-gray-700 mb-2">No saved projects yet</h2>
            <p className="text-gray-500 text-sm mb-6">Save your project idea privately, then post it to the job board when you&apos;re ready.</p>
            <Link
              href="/create-lead"
              className="inline-flex items-center gap-2 bg-brand text-white px-6 py-3 rounded-xl font-semibold hover:bg-brand-dark transition-colors"
            >
              <Plus className="w-4 h-4" />
              Create Your First Project
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {projects.map((project) => {
              const originalPhoto = parseProjectImageUrls(project.photos)[0];
              const visualizerImage = parseProjectImageUrls(project.visualizerImages)[0];
              const recommendationCategory = getRecommendationCategory(`${project.category} ${project.title} ${project.description}`);
              return (
              <div key={project.id} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm">
                <div className="flex flex-col items-start justify-between gap-4 sm:flex-row">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <h3 className="font-semibold text-gray-900 truncate">{project.title}</h3>
                      {statusBadge(project.status)}
                    </div>

                    <p className="text-sm text-gray-500 line-clamp-2 mb-2">{project.description}</p>

                    {(originalPhoto || visualizerImage) && (
                      <div className="mb-3 grid max-w-xl grid-cols-2 gap-3">
                        {originalPhoto && (
                          <div>
                            <div className="relative h-32 overflow-hidden rounded-lg bg-gray-100">
                              <PrivatePhotoThumbnail src={originalPhoto} alt={`Original photo for ${project.title}`} />
                            </div>
                            <p className="mt-1 text-xs text-gray-500">Original photo</p>
                          </div>
                        )}
                        {visualizerImage && (
                          <div>
                            <div className="relative h-32 overflow-hidden rounded-lg bg-gray-100">
                              <PrivatePhotoThumbnail src={visualizerImage} alt={`AI concept for ${project.title}`} />
                            </div>
                            <p className="mt-1 text-xs text-gray-500">AI concept</p>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3 text-xs text-gray-400">
                      {project.category && (
                        <span className="bg-gray-100 px-2 py-0.5 rounded-full">{project.category}</span>
                      )}
                      {displayLocation(project) && (
                        <span>{displayLocation(project)}</span>
                      )}
                      {project.budget && (
                        <span className="text-green-700 font-medium">{project.budget}</span>
                      )}
                      <span>Saved {new Date(project.updatedAt).toLocaleDateString()}</span>
                    </div>

                    {project.postedAsLead && (
                      <Link
                        href={`/homeowner/jobs/${project.postedAsLead.id}`}
                        className="inline-flex items-center gap-1 mt-2 text-xs text-brand font-medium hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        View live listing
                      </Link>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap gap-2 flex-shrink-0 sm:flex-col">
                    {project.status !== "posted" && (
                      <button
                        onClick={() => handlePublish(project)}
                        disabled={publishing === project.id || deleting === project.id || editing !== null}
                        className="inline-flex items-center gap-1.5 bg-brand text-white text-xs font-semibold px-3 py-2 rounded-lg hover:bg-brand-dark transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {publishing === project.id ? (
                          <>
                            <div className="animate-spin rounded-full h-3 w-3 border-b border-white"></div>
                            Posting...
                          </>
                        ) : (
                          <>
                            <Upload className="w-3 h-3" />
                            Post to Board
                          </>
                        )}
                      </button>
                    )}
                    {project.status === "posted" && (
                      <button
                        onClick={() => handlePublish(project)}
                        disabled
                        className="inline-flex items-center gap-1.5 bg-green-100 text-green-700 text-xs font-semibold px-3 py-2 rounded-lg cursor-default"
                      >
                        <Sparkles className="w-3 h-3" />
                        Posted
                      </button>
                    )}
                    {project.status === "draft" && (
                      <button
                        type="button"
                        onClick={() => startEditing(project)}
                        disabled={editing !== null || publishing !== null || deleting !== null}
                        className="inline-flex items-center gap-1.5 bg-gray-100 text-gray-700 text-xs font-semibold px-3 py-2 rounded-lg hover:bg-gray-200 disabled:opacity-50"
                      >
                        <Pencil className="w-3 h-3" />
                        Edit Project
                      </button>
                    )}
                    {recommendationCategory && (
                      <button
                        type="button"
                        onClick={() => setRecommendationProject(recommendationProject === project.id ? null : project.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-gray-100 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200"
                      >
                        {recommendationProject === project.id ? "Hide product ideas" : "See product ideas"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setTimelineProject(timelineProject === project.id ? null : project.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-gray-100 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200"
                    >
                      {timelineProject === project.id ? "Hide timeline" : "Project timeline"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDocumentsProject(documentsProject === project.id ? null : project.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-gray-100 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200"
                    >{documentsProject === project.id ? "Hide project files" : "Private project files"}</button>
                    {project.postedAsLeadId && <button
                      type="button"
                      onClick={() => setActivityProject(activityProject === project.id ? null : project.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-gray-100 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200"
                    >{activityProject === project.id ? "Hide job activity" : "Quotes and appointments"}</button>}
                    <button
                      type="button"
                      onClick={() =>
                        router.push(
                          `/homeowner/saved-projects?assistantProject=${encodeURIComponent(project.id)}`,
                        )
                      }
                      disabled={editing !== null || publishing !== null || deleting !== null}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand/10 px-3 py-2 text-xs font-semibold text-brand hover:bg-brand/20 disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3" />
                      Plan with AI
                    </button>
                    <button
                      onClick={() => handleDelete(project)}
                      disabled={deleting === project.id || publishing === project.id || editing !== null}
                      className="inline-flex items-center gap-1.5 bg-gray-100 text-gray-600 text-xs font-semibold px-3 py-2 rounded-lg hover:bg-red-50 hover:text-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {deleting === project.id ? (
                        <div className="animate-spin rounded-full h-3 w-3 border-b border-gray-500"></div>
                      ) : (
                        <Trash2 className="w-3 h-3" />
                      )}
                      Delete
                    </button>
                  </div>
                </div>
                {recommendationProject === project.id && recommendationCategory && (
                  <BlogProductRecommendations category={recommendationCategory} surface="saved_project" />
                )}
                {timelineProject === project.id && <SavedProjectTimeline projectId={project.id} jobId={project.postedAsLeadId} />}
                {documentsProject === project.id && <ProjectPropertyDocuments project={project} />}
                {activityProject === project.id && project.postedAsLeadId && <SavedProjectJobOverview jobId={project.postedAsLeadId} jobStatus={project.postedAsLead?.status ?? null} />}
                {editing?.id === project.id && (
                  <form onSubmit={handleSaveEdit} className="mt-4 space-y-3 border-t border-gray-200 pt-4">
                    <label className="block text-sm font-medium text-gray-700">
                      Title
                      <input className="mt-1 w-full rounded border border-gray-300 p-2" maxLength={120} required value={editing.title} onChange={(event) => setEditing({ ...editing, title: event.target.value })} />
                    </label>
                    <label className="block text-sm font-medium text-gray-700">
                      Description
                      <textarea className="mt-1 w-full rounded border border-gray-300 p-2" maxLength={3000} required value={editing.description} onChange={(event) => setEditing({ ...editing, description: event.target.value })} />
                    </label>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <label className="block text-sm font-medium text-gray-700">
                        City
                        <input className="mt-1 w-full rounded border border-gray-300 p-2" maxLength={100} value={editing.city} onChange={(event) => setEditing({ ...editing, city: event.target.value })} />
                      </label>
                      <label className="block text-sm font-medium text-gray-700">
                        Province
                        <input className="mt-1 w-full rounded border border-gray-300 p-2" maxLength={50} value={editing.province} onChange={(event) => setEditing({ ...editing, province: event.target.value })} />
                      </label>
                      <label className="block text-sm font-medium text-gray-700">
                        Postal code
                        <input className="mt-1 w-full rounded border border-gray-300 p-2" maxLength={20} value={editing.zipCode} onChange={(event) => setEditing({ ...editing, zipCode: event.target.value })} />
                      </label>
                    </div>
                    <div className="flex gap-2">
                      <button type="submit" disabled={savingEdit} className="rounded bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
                        {savingEdit ? "Saving..." : "Save Changes"}
                      </button>
                      <button type="button" disabled={savingEdit} onClick={() => setEditing(null)} className="rounded bg-gray-100 px-3 py-2 text-sm font-semibold text-gray-700 disabled:opacity-50">
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
