"use client";

import { useState } from "react";

interface CategoryGroup { id: string; name: string }

export default function PlanDraft({ categories }: { categories: CategoryGroup[] }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [lead, setLead] = useState("");
  const [ai, setAi] = useState("");
  const [trial, setTrial] = useState("");
  const [offer, setOffer] = useState("");
  const [selected, setSelected] = useState<string[]>([]);

  return <details className="mt-5 rounded-lg border border-rose-100 p-4">
    <summary className="cursor-pointer font-semibold text-brand">Prepare a hypothetical plan and offer</summary>
    <p className="mt-2 text-sm text-slate-600">Scratchpad only: values stay in this browser until the page closes. They are not saved, approved, used for checkout or applied to subscribers. Trial checkout remains blocked pending business verification.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label className="text-sm font-medium">Plan name<input maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className="mt-1 block w-full rounded border border-slate-300 p-2" /></label>
      <label className="text-sm font-medium">Proposed monthly price (CAD)<input type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="mt-1 block w-full rounded border border-slate-300 p-2" /></label>
      <label className="text-sm font-medium">Proposed trial days<input type="number" min="0" step="1" value={trial} onChange={(e) => setTrial(e.target.value)} className="mt-1 block w-full rounded border border-slate-300 p-2" /></label>
      <label className="text-sm font-medium">Monthly lead credits<input type="number" min="0" step="1" value={lead} onChange={(e) => setLead(e.target.value)} className="mt-1 block w-full rounded border border-slate-300 p-2" /></label>
      <label className="text-sm font-medium">Monthly AI credits<input type="number" min="0" step="1" value={ai} onChange={(e) => setAi(e.target.value)} className="mt-1 block w-full rounded border border-slate-300 p-2" /></label>
      <label className="text-sm font-medium">Promotion terms (notes only)<input maxLength={200} value={offer} onChange={(e) => setOffer(e.target.value)} className="mt-1 block w-full rounded border border-slate-300 p-2" /></label>
    </div>
    <fieldset className="mt-4">
      <legend className="text-sm font-medium">Proposed category groups</legend>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {categories.map((category) => <label key={category.id} className="text-sm text-slate-700">
          <input type="checkbox" checked={selected.includes(category.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, category.id] : selected.filter((id) => id !== category.id))} className="mr-2" />{category.name}
        </label>)}
      </div>
    </fieldset>
  </details>;
}
