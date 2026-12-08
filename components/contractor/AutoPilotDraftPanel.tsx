"use client";

import { useCallback, useEffect, useState } from "react";

type AutoPilotDraft = {
  id: string;
  draftContent: string;
  creditsCharged: number;
  createdAt: string;
};

export default function AutoPilotDraftPanel({
  conversationId,
  onUseDraft,
  composerOccupied,
}: {
  conversationId: string;
  onUseDraft: (content: string) => void;
  composerOccupied: boolean;
}) {
  const [drafts, setDrafts] = useState<AutoPilotDraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [available, setAvailable] = useState(false);
  const [loading, setLoading] = useState(false);

  const loadDrafts = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(
          `/api/contractor/autopilot?conversationId=${encodeURIComponent(conversationId)}`,
          { cache: "no-store", signal: signal ?? null },
        );
        const data = await response.json();
        if (response.status === 503) {
          setDrafts([]);
          setAvailable(false);
          return;
        }
        if (!response.ok) {
          throw new Error(data.error || "AI drafts are unavailable.");
        }
        const nextDrafts = (data.recentActivity ?? []).filter(
          (item: AutoPilotDraft & { status: string }) =>
            item.status === "drafted" && typeof item.draftContent === "string",
        );
        setDrafts(nextDrafts);
        setAvailable(data.enabled === true || nextDrafts.length > 0);
      } catch (loadError: unknown) {
        if (!signal?.aborted) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "AI drafts are unavailable.",
          );
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [conversationId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadDrafts(controller.signal);
    return () => controller.abort();
  }, [loadDrafts]);

  if (!available && !error) return null;

  return (
    <section className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
      <h3 className="font-semibold text-slate-900">Private AI reply drafts</h3>
      <p className="mt-1 text-sm text-slate-700">
        These drafts are visible only to you. Review and edit before choosing to
        send one; nothing is sent automatically.
      </p>
      <button
        type="button"
        onClick={() => void loadDrafts()}
        disabled={loading}
        className="mt-2 text-sm font-semibold text-rose-800 underline disabled:opacity-50"
      >
        {loading ? "Checking drafts..." : "Refresh drafts"}
      </button>
      {!loading && !drafts.length && !error && (
        <p className="mt-2 text-sm text-slate-700">No drafts yet.</p>
      )}
      {composerOccupied && drafts.length > 0 && (
        <p className="mt-2 text-sm text-slate-700">
          Clear or send your current message before using a draft.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="mt-3 space-y-3">
        {drafts.map((draft) => (
          <article key={draft.id} className="rounded-md bg-white p-3">
            <p className="whitespace-pre-wrap text-sm text-slate-800">
              {draft.draftContent}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              {draft.creditsCharged.toLocaleString()} AI credits ·{" "}
              {new Date(draft.createdAt).toLocaleString()}
            </p>
            <button
              type="button"
              onClick={() => onUseDraft(draft.draftContent)}
              disabled={composerOccupied}
              className="mt-2 rounded-md border border-rose-300 px-3 py-1.5 text-sm font-semibold text-rose-800 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Review in message composer
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
