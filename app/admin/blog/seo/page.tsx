"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { APPROVED_AFFILIATE_PRODUCTS, CATALOGUE_GUIDE_SLOT_PREFIX } from "@/lib/seo/affiliate-products";
import SeoArticleMarkdown from "@/components/blog/SeoArticleMarkdown";
import { optimizeBrowserPhoto } from "@/lib/browser-photo-optimization";
import { SeoCatalogueReview } from "@/components/admin/SeoCatalogueReview";
import { SeoProposalReview } from "@/components/admin/SeoProposalReview";
import { APPROVED_SEO_TOPICS } from "@/lib/seo/topics";

interface SeoArticle {
  id: string;
  slotKey: string | null;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  category: string;
  tags: string[];
  seoTitle: string;
  seoDescription: string;
  affiliateProductIds: string[];
  catalogueProducts: { id: string; name: string; active: boolean; editorialStatus: string; verificationStatus: string }[] | null;
  status: "draft" | "approved" | "rejected" | "published" | "failed";
  scheduledFor: string | null;
  autoScheduleAuthorized: boolean | null;
  publishedAt: string | null;
  generationError: string | null;
  createdAt: string;
}

interface SeoDraftBudget {
  limitMicros: number;
  confirmedMicros: number;
  heldMicros: number;
  remainingMicros: number;
  requestCount: number;
  unresolvedCount: number;
}

type EditableArticle = Pick<
  SeoArticle,
  | "title"
  | "excerpt"
  | "content"
  | "seoTitle"
  | "seoDescription"
  | "tags"
  | "affiliateProductIds"
>;

export default function SeoArticleReviewPage() {
  const [articles, setArticles] = useState<SeoArticle[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [edit, setEdit] = useState<EditableArticle | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [budget, setBudget] = useState<SeoDraftBudget | null>(null);
  const [budgetError, setBudgetError] = useState("");
  const [catalogueError, setCatalogueError] = useState("");
  const [budgetLoaded, setBudgetLoaded] = useState(false);
  const [weeklySchedule, setWeeklySchedule] = useState<number | null>(null);
  const [scheduleMessage, setScheduleMessage] = useState("");
  const [autoPublish, setAutoPublish] = useState(false);
  const [schedulePaused, setSchedulePaused] = useState(false);
  const [articleSchedule, setArticleSchedule] = useState<Record<string, string>>({});
  const [imageBusy, setImageBusy] = useState(false);
  const [catalogueArticleId, setCatalogueArticleId] = useState<string | null>(null);
  const [guideTopic, setGuideTopic] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/admin/seo-settings", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load schedule.");
        if (active) {
          setWeeklySchedule(data.weeklyLimit);
          setAutoPublish(data.autoPublish);
          setSchedulePaused(data.paused);
        }
      })
      .catch((cause: unknown) => {
        if (active) setScheduleMessage(cause instanceof Error ? cause.message : "Unable to load schedule.");
      });
    return () => { active = false; };
  }, []);

  async function saveSchedule() {
    if (weeklySchedule === null) return;
    if (autoPublish && !window.confirm("Enable the publishing preference for separately authorized articles? Production flags and a scheduler are still required.")) return;
    setBusy(true);
    setScheduleMessage("");
    try {
      const response = await fetch("/api/admin/seo-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weeklyLimit: weeklySchedule, autoPublish, paused: schedulePaused }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save schedule.");
      setScheduleMessage("Schedule preferences saved. Publishing also requires the deployment gates, scheduler and per-article authorization.");
    } catch (cause) {
      setScheduleMessage(cause instanceof Error ? cause.message : "Unable to save schedule.");
    } finally {
      setBusy(false);
    }
  }

  async function setArticleScheduleAuthorization(id: string, cancel: boolean) {
      if (dirty && selectedId === id) {
        setError("Save your edits and reapprove before scheduling this article.");
        return;
      }
      const raw = articleSchedule[id];
      const date = raw ? new Date(raw) : null;
      if (!cancel && (!date || !Number.isFinite(date.getTime()))) {
        setError("Choose a valid publication date and time.");
        return;
      }
      const scheduledFor = !cancel && date ? date.toISOString() : null;
      if (!window.confirm(cancel ? "Cancel automatic publication for this article?" : "Authorize automatic publication of this approved article at or after the selected time, when the configured scheduler and gates are enabled?")) return;
      await performAction(async () => {
        const response = await fetch(`/api/admin/seo-articles/${id}/schedule`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scheduledFor }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to update schedule.");
        await refresh();
        setMessage(cancel ? "Automatic publication cancelled." : "Automatic publication authorized; deployment gates and a scheduler are still required.");
      });
  }

  const refresh = useCallback(async () => {
    setError("");
    setBudgetLoaded(false);
    const response = await fetch("/api/admin/seo-articles", {
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load articles");
    setArticles(data.articles);
    setBudget(data.budget);
    setBudgetError(data.budgetError || "");
    setCatalogueError(data.catalogueError || "");
    setBudgetLoaded(true);
  }, []);

  useEffect(() => {
    refresh()
      .catch((cause: unknown) =>
        setError(
          cause instanceof Error ? cause.message : "Unable to load articles",
        ),
      )
      .finally(() => setLoading(false));
  }, [refresh]);

  function startEditing(article: SeoArticle) {
    if (dirty && !window.confirm("Discard your unsaved edits?")) return;
    setCatalogueArticleId(null);
    setSelectedId(article.id);
    setEdit({
      title: article.title,
      excerpt: article.excerpt,
      content: article.content,
      seoTitle: article.seoTitle,
      seoDescription: article.seoDescription,
      tags: article.tags,
      affiliateProductIds: article.affiliateProductIds,
    });
    setDirty(false);
    setMessage("");
  }

  async function saveArticle() {
    if (!selectedId || !edit) return;
    const requiresFreshApproval = selectedArticle?.status !== "draft";
    await performAction(async () => {
      const response = await fetch(`/api/admin/seo-articles/${selectedId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(edit),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save article");
      await refresh();
      setDirty(false);
      setMessage(
        requiresFreshApproval
          ? "Draft saved. Review and approve this version before publishing."
          : "Draft saved.",
      );
    });
  }

  async function uploadArticleImage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!edit) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) {
      setError("Choose an editorial image to upload.");
      return;
    }
    setImageBusy(true);
    setBusy(true);
    setError("");
    try {
      const optimized = await optimizeBrowserPhoto(file, {
        width: 1920,
        height: 1920,
        maxUploadBytes: 10 * 1024 * 1024,
      });
      form.set("file", optimized);
      const response = await fetch("/api/admin/seo-images", {
        method: "POST",
        body: form,
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to upload editorial image.");
      updateEdit(
        "content",
        `${edit.content.trim()}\n\n${data.markdown}`.trim(),
      );
      formElement.reset();
      setMessage(
        "Optimized image added to the draft. Save and reapprove the article before publishing.",
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to upload editorial image.",
      );
    } finally {
      setImageBusy(false);
      setBusy(false);
    }
  }

  async function setArticleStatus(
    id: string,
    action: "approve" | "reject" | "publish",
  ) {
    if (dirty && selectedId === id) {
      setError(
        "Save your edits before approving, rejecting or publishing this article.",
      );
      return;
    }
    const confirmation = {
      approve: "Approve this draft for human-reviewed publication?",
      reject: "Reject this draft? It will not be published.",
      publish: "Publish this approved article publicly now?",
    }[action];
    if (!window.confirm(confirmation)) return;

    await performAction(async () => {
      const response = await fetch(`/api/admin/seo-articles/${id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || `Unable to ${action} article`);
      await refresh();
      setMessage(
        action === "publish"
          ? "Article is now public."
          : action === "approve"
            ? "Article approved; it remains private until explicitly published."
            : "Article rejected.",
      );
      if (selectedId === id && action !== "approve") {
        setSelectedId(null);
        setEdit(null);
      }
    });
  }

  async function performAction(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The action failed");
    } finally {
      setBusy(false);
    }
  }

  async function prepareCatalogueGuide() {
    if (!guideTopic) {
      setError("Choose an approved topic for the buying guide.");
      return;
    }
    await performAction(async () => {
      const response = await fetch("/api/admin/seo-articles/catalogue-guide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topicId: guideTopic }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to prepare the buying guide.");
      setGuideTopic("");
      try {
        await refresh();
        setMessage("Private guide starter created. Rewrite and review it before approval.");
      } catch {
        setError("Guide starter was created, but the article list could not be refreshed.");
      }
    });
  }

  const selectedArticle = articles.find((article) => article.id === selectedId);

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-7xl">
        <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link
              href="/admin"
              className="text-sm text-rose-800 hover:underline"
            >
              Back to Admin Dashboard
            </Link>
            <h1 className="mt-2 text-3xl font-bold text-slate-900">
              Blog AI Studio
            </h1>
            <p className="mt-2 max-w-3xl text-slate-600">
              Generated articles remain private drafts. New-article approval does not
              publish; an explicit publish or scheduled-publication authorization is required.
            </p>
            <Link href="/admin/inspiration" className="mt-2 inline-block text-sm font-semibold text-rose-800 hover:underline">
              Inspiration and affiliate products
            </Link>
          </div>
          <button
            onClick={() => performAction(refresh)}
            disabled={busy}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium disabled:opacity-50"
          >
            Refresh
          </button>
        </div>

        {error && (
          <p role="alert" className="mb-4 rounded bg-red-50 p-3 text-red-800">
            {error}
          </p>
        )}
        {message && (
          <p
            role="status"
            className="mb-4 rounded bg-green-50 p-3 text-green-800"
          >
            {message}
          </p>
        )}

        <SeoProposalReview onChanged={refresh} />

        <section className="mb-6 rounded-lg border border-rose-100 bg-white p-4 text-sm text-slate-700" aria-label="Preferred SEO schedule">
          <h2 className="font-bold text-slate-900">Preferred publication schedule</h2>
          <p className="mt-1">Choose three to five weekday slots at 14:00 UTC. Generation remains disabled. Automatic publication requires these preferences, deployment gates, a scheduler and separate authorization for each reviewed article.</p>
          {weeklySchedule !== null && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <label htmlFor="seo-weekly-schedule" className="font-medium">Slots per week</label>
              <select id="seo-weekly-schedule" value={weeklySchedule} onChange={(event) => setWeeklySchedule(Number(event.target.value))} className="rounded border border-slate-300 px-3 py-2">
                <option value={3}>3 (Monday, Wednesday, Friday)</option>
                <option value={4}>4 (Monday, Tuesday, Thursday, Friday)</option>
                <option value={5}>5 (weekdays)</option>
              </select>
              <button type="button" onClick={saveSchedule} disabled={busy} className="rounded bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50">Save preference</button>
            </div>
          )}
          {weeklySchedule !== null && (
            <div className="mt-3 flex flex-wrap gap-4">
              <label><input type="checkbox" checked={autoPublish} onChange={(event) => setAutoPublish(event.target.checked)} /> Permit authorized scheduled articles</label>
              <label><input type="checkbox" checked={schedulePaused} onChange={(event) => setSchedulePaused(event.target.checked)} /> Pause scheduled publishing</label>
            </div>
          )}
          {scheduleMessage && <p role="status" className="mt-2">{scheduleMessage}</p>}
        </section>

        <section
          aria-label="Drafting budget"
          className="mb-6 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700"
        >
          <h2 className="font-semibold text-slate-900">AI drafting budget</h2>
          <p className="mt-1">
            Automatic drafting is disabled until spending controls and
            configuration are approved.
          </p>
          {!budgetLoaded ? (
            <p className="mt-1">
              {loading
                ? "Loading budget information…"
                : "Budget information is unavailable; refresh to retry."}
            </p>
          ) : budgetError ? (
            <p role="alert" className="mt-1 text-red-800">
              {budgetError}
            </p>
          ) : budget ? (
            <p className="mt-1">
              UTC month: limit ${(budget.limitMicros / 1_000_000).toFixed(2)}{" "}
              USD; confirmed estimated cost $
              {(budget.confirmedMicros / 1_000_000).toFixed(4)}; conservatively
              reserved ${(budget.heldMicros / 1_000_000).toFixed(4)}; available
              ${(budget.remainingMicros / 1_000_000).toFixed(4)}.{" "}
              {budget.requestCount} requests; {budget.unresolvedCount}{" "}
              unresolved.
            </p>
          ) : (
            <p className="mt-1">
              No valid monthly drafting budget is configured.
            </p>
          )}
        </section>

        {catalogueError && <p role="alert" className="mb-4 text-sm text-red-700">{catalogueError}</p>}
        <section className="mb-6 rounded-lg border border-rose-100 bg-white p-5">
          <h2 className="font-semibold text-slate-900">Prepare a catalogue buying guide</h2>
          <p className="mt-1 text-sm text-slate-600">
            Creates a private starter from an approved topic and currently verified catalogue products.
            No AI, paid service or publishing is started. Substantial topic-specific rewriting and review are required before approval.
            Rewrite or reject an existing starter before preparing another.
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="text-sm font-medium">
              Approved topic
              <select value={guideTopic} onChange={(event) => setGuideTopic(event.target.value)} className="mt-1 block max-w-full rounded border border-slate-300 bg-white p-2">
                <option value="">Choose a topic</option>
                {APPROVED_SEO_TOPICS.map((topic) => <option key={topic.id} value={topic.id}>{topic.titleBrief}</option>)}
              </select>
            </label>
            <button type="button" disabled={busy} onClick={prepareCatalogueGuide} className="rounded bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              Prepare private starter
            </button>
          </div>
        </section>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <section aria-label="SEO article drafts" className="space-y-3">
            {loading ? (
              <p className="rounded-lg bg-white p-5 text-slate-600">
                Loading review queue…
              </p>
            ) : articles.length === 0 ? (
              <p className="rounded-lg bg-white p-5 text-slate-600">
                No generated articles yet. Scheduled drafting requires approved
                automation settings and an AI usage budget.
              </p>
            ) : (
              articles.map((article) => (
                <article
                  key={article.id}
                  className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="font-semibold text-slate-900">
                        {article.title}
                      </h2>
                      <p className="mt-1 text-sm text-slate-500">
                        {article.category} · {article.slug}
                      </p>
                    </div>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium uppercase text-slate-700">
                      {article.status}
                    </span>
                  </div>
                  <p className="mt-3 text-sm text-slate-600">
                    Planned time: {formatDate(article.scheduledFor)}
                    {article.status === "published"
                      ? ` · Published: ${formatDate(article.publishedAt)}`
                      : ""}
                  </p>
                  {article.status === "approved" && (
                    <p className="mt-1 text-xs text-slate-600">
                      {article.autoScheduleAuthorized === null
                        ? "Automatic publication authorization unavailable."
                        : article.autoScheduleAuthorized
                          ? "Automatic publication authorized (subject to scheduler and gates)."
                          : "Automatic publication not authorized."}
                    </p>
                  )}
                  {article.generationError && (
                    <p className="mt-2 text-sm text-red-700">
                      Generation failure: {article.generationError}
                    </p>
                  )}
                  {article.slotKey?.startsWith(CATALOGUE_GUIDE_SLOT_PREFIX) && article.status !== "published" && (
                    <p className="mt-2 text-sm text-amber-800">
                      Catalogue starter: substantially rewrite it with verified topic-specific information and remove its editorial note before approval.
                    </p>
                  )}
                  {article.catalogueProducts && article.catalogueProducts.length > 0 && (
                    <p className="mt-2 text-sm text-slate-600">
                      Selected catalogue recommendations:{" "}
                      {article.catalogueProducts.map((product) =>
                        `${product.name}${product.active && product.editorialStatus === "approved" && product.verificationStatus === "verified" ? "" : " (currently unavailable)"}`,
                      ).join(", ")}.
                      Public recommendations also depend on current catalogue status and category.
                    </p>
                  )}
                  <div className="mt-4 flex flex-wrap gap-2">
                    {article.status !== "published" && (
                      <button
                        onClick={() => startEditing(article)}
                        className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50"
                      >
                        Edit
                      </button>
                    )}
                    {(article.status === "draft" || article.status === "approved") && (
                      <button
                        type="button"
                        disabled={busy || (dirty && selectedId === article.id)}
                        onClick={() => setCatalogueArticleId(catalogueArticleId === article.id ? null : article.id)}
                        className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50"
                      >
                        {catalogueArticleId === article.id ? "Close recommendations" : "Manage recommendations"}
                      </button>
                    )}
                    {article.status === "draft" && (
                      <button
                        disabled={busy}
                        onClick={() => setArticleStatus(article.id, "approve")}
                        className="rounded bg-emerald-700 px-3 py-1.5 text-sm text-white disabled:opacity-50"
                      >
                        Approve
                      </button>
                    )}
                    {article.status === "approved" && (
                      <button
                        disabled={busy}
                        onClick={() => setArticleStatus(article.id, "publish")}
                        className="rounded bg-rose-800 px-3 py-1.5 text-sm text-white disabled:opacity-50"
                      >
                        Publish now
                      </button>
                    )}
                    {article.status !== "published" &&
                      article.status !== "rejected" && (
                        <button
                          disabled={busy}
                          onClick={() => setArticleStatus(article.id, "reject")}
                          className="rounded border border-red-300 px-3 py-1.5 text-sm text-red-700 disabled:opacity-50"
                        >
                          Reject
                        </button>
                      )}
                    {article.status === "published" && (
                      <Link
                        href={`/blog/${article.slug}`}
                        target="_blank"
                        className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50"
                      >
                        View published article
                      </Link>
                    )}
                  </div>
                  {catalogueArticleId === article.id && (
                    <SeoCatalogueReview
                      articleId={article.id}
                      disabled={busy || (dirty && selectedId === article.id)}
                      onSaved={async () => {
                        await refresh();
                        setCatalogueArticleId(null);
                        setMessage("Recommendations saved. Reapprove the article before publishing.");
                      }}
                    />
                  )}
                  {article.status === "approved" && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <label htmlFor={`seo-schedule-${article.id}`} className="text-sm">Automatic publication time</label>
                      <input id={`seo-schedule-${article.id}`} type="datetime-local" value={articleSchedule[article.id] || ""} onChange={(event) => setArticleSchedule((current) => ({ ...current, [article.id]: event.target.value }))} className="rounded border border-slate-300 px-2 py-1 text-sm" />
                      <button type="button" disabled={busy} onClick={() => setArticleScheduleAuthorization(article.id, false)} className="rounded border border-rose-300 px-3 py-1.5 text-sm text-rose-800 disabled:opacity-50">Authorize schedule</button>
                      <button type="button" disabled={busy} onClick={() => setArticleScheduleAuthorization(article.id, true)} className="rounded border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50">Cancel schedule</button>
                    </div>
                  )}
                </article>
              ))
            )}
          </section>

          <section
            aria-label="Edit SEO article"
            className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
          >
            {!edit ? (
              <p className="text-slate-600">
                Select an article to review or edit.
              </p>
            ) : (
              <fieldset disabled={busy} className="space-y-4">
                <h2 className="text-xl font-semibold text-slate-900">
                  Edit{" "}
                  {selectedArticle?.status === "published"
                    ? "article"
                    : "draft"}
                </h2>
                <label className="block text-sm font-medium text-slate-700">
                  Title
                  <input
                    value={edit.title}
                    onChange={(event) =>
                      updateEdit("title", event.target.value)
                    }
                    className="mt-1 w-full rounded border p-2"
                  />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Excerpt
                  <textarea
                    value={edit.excerpt}
                    onChange={(event) =>
                      updateEdit("excerpt", event.target.value)
                    }
                    rows={3}
                    className="mt-1 w-full rounded border p-2"
                  />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Article content (Markdown)
                  <textarea
                    value={edit.content}
                    onChange={(event) =>
                      updateEdit("content", event.target.value)
                    }
                    rows={18}
                    className="mt-1 w-full rounded border p-2 font-mono text-sm"
                  />
                </label>
                <form
                  onSubmit={uploadArticleImage}
                  className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2"
                >
                  <div className="sm:col-span-2">
                    <p className="font-medium text-slate-900">
                      Add an optimized editorial image
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Use only QuoteXbert-owned or licensed images. Do not upload
                      Amazon product imagery unless its use is explicitly
                      authorized.
                    </p>
                  </div>
                  <label className="text-sm font-medium text-slate-700">
                    Image
                    <input
                      name="file"
                      type="file"
                      required
                      accept="image/jpeg,image/png,image/webp"
                      className="mt-1 block w-full rounded border bg-white p-2"
                    />
                  </label>
                  <label className="text-sm font-medium text-slate-700">
                    Descriptive alt text
                    <input
                      name="alt"
                      required
                      minLength={3}
                      maxLength={220}
                      className="mt-1 w-full rounded border bg-white p-2"
                    />
                  </label>
                  <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                    Public image credit
                    <input
                      name="credit"
                      required
                      minLength={3}
                      maxLength={220}
                      placeholder="QuoteXbert-owned image or licensed creator credit"
                      className="mt-1 w-full rounded border bg-white p-2"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={busy || imageBusy}
                    className="rounded bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:justify-self-start"
                  >
                    {imageBusy ? "Optimizing and uploading…" : "Add image to draft"}
                  </button>
                </form>
                <details className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <summary className="cursor-pointer font-medium text-slate-900">
                    Preview unpublished article
                  </summary>
                  <article className="mt-4 rounded-lg bg-white p-5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Private preview · not published
                    </p>
                    <h3 className="mt-3 text-2xl font-bold text-slate-900">
                      {edit.title || "Untitled article"}
                    </h3>
                    <p className="mt-2 text-slate-600">
                      {edit.excerpt || "Add an excerpt to preview the article."}
                    </p>
                    <dl className="mt-4 grid gap-2 rounded-md bg-slate-50 p-3 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="font-semibold text-slate-700">
                          SEO title
                        </dt>
                        <dd className="break-words text-slate-600">
                          {edit.seoTitle || "Not set"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-slate-700">
                          Meta description
                        </dt>
                        <dd className="break-words text-slate-600">
                          {edit.seoDescription || "Not set"}
                        </dd>
                      </div>
                    </dl>
                    <div className="prose prose-lg mt-5 max-w-none prose-headings:text-slate-900 prose-p:text-slate-700 prose-a:text-orange-700 prose-strong:text-slate-900">
                      {edit.content ? (
                        <SeoArticleMarkdown content={edit.content} />
                      ) : (
                        <p>Add article content to preview it.</p>
                      )}
                    </div>
                  </article>
                </details>
                <label className="block text-sm font-medium text-slate-700">
                  SEO title
                  <input
                    value={edit.seoTitle}
                    onChange={(event) =>
                      updateEdit("seoTitle", event.target.value)
                    }
                    className="mt-1 w-full rounded border p-2"
                  />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Meta description
                  <textarea
                    value={edit.seoDescription}
                    onChange={(event) =>
                      updateEdit("seoDescription", event.target.value)
                    }
                    rows={2}
                    className="mt-1 w-full rounded border p-2"
                  />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Tags (comma-separated)
                  <input
                    value={edit.tags.join(", ")}
                    onChange={(event) =>
                      updateEdit(
                        "tags",
                        event.target.value
                          .split(",")
                          .map((tag) => tag.trim())
                          .filter(Boolean),
                      )
                    }
                    className="mt-1 w-full rounded border p-2"
                  />
                </label>
                <fieldset>
                  <legend className="text-sm font-medium text-slate-700">
                    Approved affiliate products
                  </legend>
                  {APPROVED_AFFILIATE_PRODUCTS.length === 0 ? (
                    <p className="mt-1 text-sm text-slate-500">
                      No inline affiliate products are configured. Manage catalogue
                      recommendations from the article list.
                    </p>
                  ) : (
                    APPROVED_AFFILIATE_PRODUCTS.map((product) => (
                      <label
                        key={product.id}
                        className="mt-2 flex items-center gap-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={edit.affiliateProductIds.includes(
                            product.id,
                          )}
                          onChange={(event) =>
                            updateEdit(
                              "affiliateProductIds",
                              event.target.checked
                                ? [...edit.affiliateProductIds, product.id]
                                : edit.affiliateProductIds.filter(
                                    (id) => id !== product.id,
                                  ),
                            )
                          }
                        />
                        {product.name}
                      </label>
                    ))
                  )}
                </fieldset>
                <div className="flex gap-2">
                  <button
                    disabled={busy || selectedArticle?.status === "published"}
                    onClick={saveArticle}
                    className="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50"
                  >
                    Save changes
                  </button>
                  <button
                    onClick={() => {
                      if (
                        dirty &&
                        !window.confirm("Discard your unsaved edits?")
                      )
                        return;
                      setSelectedId(null);
                      setEdit(null);
                      setDirty(false);
                    }}
                    className="rounded border px-4 py-2"
                  >
                    Close
                  </button>
                </div>
              </fieldset>
            )}
          </section>
        </div>
      </div>
    </main>
  );

  function updateEdit<Key extends keyof EditableArticle>(
    key: Key,
    value: EditableArticle[Key],
  ) {
    setEdit((current) => (current ? { ...current, [key]: value } : current));
    setDirty(true);
  }
}

function formatDate(value: string | null) {
  if (!value) return "Not scheduled";
  return new Date(value).toLocaleString("en-CA", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
