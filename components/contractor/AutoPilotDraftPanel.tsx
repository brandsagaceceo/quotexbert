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
}: {
  conversationId: string;
  onUseDraft: (content: string) => void;
}) {
  const [drafts, setDrafts] = useState<AutoPilotDraft[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadDrafts = useCallback(async () => {
    const response = await fetch(
      `/api/contractor/autopilot?conversationId=${encodeURIComponent(conversationId)}`,
      { cache: "no-store" },
    );
    const data = await response.json();
    if (response.status === 503) {
      setDrafts([]);
      return;
    }
    if (!response.ok) {
      throw new Error(data.error || "AI drafts are unavailable.");
    }
    setDrafts(
      (data.recentActivity ?? []).filter(
        (item: AutoPilotDraft & { status: string }) =>
          item.status === "drafted" && typeof item.draftContent === "string",
      ),
    );
  }, [conversationId]);

  useEffect(() => {
    let active = true;
    loadDrafts().catch((loadError: unknown) => {
      if (active) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "AI drafts are unavailable.",
        );
      }
    });
    return () => {
      active = false;
    };
  }, [loadDrafts]);

  if (!drafts.length && !error) return null;

  return (
    <section className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
      <h3 className="font-semibold text-slate-900">Private AI reply drafts</h3>
      <p className="mt-1 text-sm text-slate-700">
        These drafts are visible only to you. Review and edit before choosing to
        send one; nothing is sent automatically.
      </p>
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
              className="mt-2 rounded-md border border-rose-300 px-3 py-1.5 text-sm font-semibold text-rose-800 hover:bg-rose-50"
            >
              Review in message composer
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
