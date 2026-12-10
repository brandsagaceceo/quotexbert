"use client";

import { useEffect, useState } from "react";

interface Product {
  id: string;
  name: string;
  category: string;
  eligible: boolean;
}

interface Selection {
  mode: "manual" | "automatic";
  selectedIds: string[];
  products: Product[];
}

export function SeoCatalogueReview({
  articleId,
  onSaved,
  disabled,
}: {
  articleId: string;
  onSaved: () => Promise<void>;
  disabled: boolean;
}) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setSelection(null);
    setError("");
    fetch(`/api/admin/seo-articles/${encodeURIComponent(articleId)}/catalogue`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load recommendations.");
        if (active) setSelection(data);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load recommendations.");
      });
    return () => { active = false; };
  }, [articleId]);

  async function save() {
    if (!selection || disabled) return;
    if (!window.confirm(
      "Save this recommendation mode? The article returns to draft and must be approved and scheduled again.",
    )) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/seo-articles/${encodeURIComponent(articleId)}/catalogue`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: selection.mode,
          productIds: selection.mode === "manual" ? selection.selectedIds : [],
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save recommendations.");
      try {
        await onSaved();
      } catch {
        setError("Recommendations were saved, but the article list could not be refreshed.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save recommendations.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 rounded-lg border border-rose-100 bg-rose-50 p-4">
      <h3 className="font-semibold text-slate-900">Article product recommendations</h3>
      <p className="mt-1 text-sm text-slate-700">
        Automatic mode shows eligible category matches. Manual mode shows only your selections;
        select none to show no products. Saving resets article approval. Changing to automatic
        clears this article&apos;s explicit product links.
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {disabled && <p className="mt-2 text-sm text-red-700">Save or discard article edits before changing recommendations.</p>}
      {!selection && !error && <p role="status" className="mt-2 text-sm">Loading recommendations…</p>}
      {selection && (
        <>
          <label className="mt-3 block text-sm font-medium">
            Recommendation mode
            <select
              value={selection.mode}
              onChange={(event) => setSelection({
                ...selection,
                mode: event.target.value === "manual" ? "manual" : "automatic",
              })}
              className="ml-2 rounded border border-slate-300 bg-white p-2"
            >
              <option value="automatic">Automatic category matches</option>
              <option value="manual">Only selected products</option>
            </select>
          </label>
          {selection.mode === "manual" && (
            <fieldset className="mt-3 space-y-2">
              <legend className="text-sm font-medium">Choose up to 10 relevant approved products</legend>
              {selection.products.length === 0 && <p className="text-sm text-slate-600">No eligible products are available.</p>}
              {selection.products.map((product) => {
                const checked = selection.selectedIds.includes(product.id);
                return (
                  <label key={product.id} className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!product.eligible && !checked}
                      onChange={(event) => setSelection({
                        ...selection,
                        selectedIds: event.target.checked
                          ? [...selection.selectedIds, product.id]
                          : selection.selectedIds.filter((id) => id !== product.id),
                      })}
                      className="mt-1"
                    />
                    <span>{product.name} · {product.category}{!product.eligible && " (unavailable; remove before saving)"}</span>
                  </label>
                );
              })}
            </fieldset>
          )}
          <button type="button" disabled={busy || disabled} onClick={save} className="mt-3 rounded bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {busy ? "Saving…" : "Save recommendations"}
          </button>
        </>
      )}
    </div>
  );
}
