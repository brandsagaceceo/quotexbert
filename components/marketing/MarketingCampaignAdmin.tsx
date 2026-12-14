"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { CampaignMetrics } from "@/lib/marketing/metrics";

type Data = {
  adsEnabled: boolean;
  settings: { enabled: boolean; frequency: number };
  inquiries: { id: string; companyName: string; images: { id: string; kind: string }[] }[];
  articles: { id: string; title: string; slug: string }[];
  products: { id: string; name: string }[];
  campaigns: { id: string; title: string; status: string; enabled: boolean; startsAt: string; endsAt: string; inquiry: { companyName: string }; article: { title: string } }[];
  metrics: Record<string, CampaignMetrics>;
};
const input = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2";
const button = "rounded-lg bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50";

export default function MarketingCampaignAdmin() {
  const [data, setData] = useState<Data | null>(null);
  const [inquiryId, setInquiryId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const response = await fetch("/api/admin/marketing/campaigns", { cache: "no-store" });
    if (!response.ok) throw new Error(response.status === 403 ? "Administrator access is required." : "Unable to load campaigns.");
    setData(await response.json() as Data);
  }, []);
  useEffect(() => { void load().catch((reason: unknown) => { console.error("[MARKETING] Campaign load failed", reason); setError("Unable to load campaigns."); }); }, [load]);

  async function send(url: string, method: "POST" | "PATCH", body: object) {
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Unable to save changes.");
      await load();
      return true;
    } catch (reason) {
      console.error("[MARKETING] Campaign update failed", reason);
      setError(reason instanceof Error ? reason.message : "Unable to save changes.");
      return false;
    } finally { setBusy(false); }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const saved = await send("/api/admin/marketing/campaigns", "POST", {
      inquiryId: values.get("inquiryId"), imageId: values.get("imageId"), articleId: values.get("articleId"),
      productId: values.get("productId"), title: values.get("title"), description: values.get("description"),
      kind: values.get("kind"), audience: values.get("audience"), specialty: values.get("specialty"),
      placements: values.getAll("placements"), startsAt: values.get("startsAt"), endsAt: values.get("endsAt"),
    });
    if (saved) { form.reset(); setInquiryId(""); }
  }

  async function settings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    await send("/api/admin/marketing/campaigns", "PATCH", {
      enabled: values.get("enabled") === "on", frequency: Number(values.get("frequency")), confirmed: values.get("confirmed") === "on",
    });
  }

  async function action(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if (await send(`/api/admin/marketing/campaigns/${encodeURIComponent(id)}`, "PATCH", {
      action: values.get("action"), note: values.get("note"), confirmed: values.get("confirmed") === "on",
    })) form.reset();
  }

  return <section className="mt-10 space-y-5 border-t border-slate-200 pt-8">
    <h2 className="text-2xl font-bold text-brand">Campaigns and placements</h2>
    <p className="text-sm text-slate-600">Approval and activation are separate. Verify non-competing business eligibility, image rights, guide content and lead protections manually. Sponsored guides must begin with “Sponsored content” or “Sponsored article”.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
    {!data && !error && <p>Loading campaigns…</p>}
    {data && <>
      <p className="text-sm font-semibold">{data.adsEnabled ? "Environment permits advertising activation." : "Advertising activation is disabled in this environment."}</p>
      <form key={`${data.settings.enabled}-${data.settings.frequency}`} onSubmit={settings} className="space-y-3 rounded-xl border bg-white p-4">
        <h3 className="font-bold">Placement settings</h3>
        <label className="block text-sm">Organic listings per advertisement <select className={input} name="frequency" defaultValue={data.settings.frequency}>{[6, 7, 8].map((n) => <option key={n}>{n}</option>)}</select></label>
        <label className="block text-sm"><input type="checkbox" name="enabled" defaultChecked={data.settings.enabled} /> Enable placements globally</label>
        <label className="block text-sm"><input type="checkbox" name="confirmed" /> I confirm activation is approved.</label>
        <button className={button} disabled={busy}>Save placement settings</button>
      </form>
      <form onSubmit={create} className="grid gap-3 rounded-xl border bg-white p-4 text-sm sm:grid-cols-2">
        <h3 className="font-bold sm:col-span-2">Create campaign draft</h3>
        <label>Reviewed business<select className={input} name="inquiryId" value={inquiryId} onChange={(event) => setInquiryId(event.target.value)} required><option value="">Select business</option>{data.inquiries.map((item) => <option key={item.id} value={item.id}>{item.companyName}</option>)}</select></label>
        <label>Approved image<select className={input} name="imageId" key={inquiryId} required><option value="">Select image</option>{data.inquiries.find((item) => item.id === inquiryId)?.images.map((image) => <option key={image.id} value={image.id}>{image.kind} · {image.id}</option>)}</select></label>
        <label>Approved published guide<select className={input} name="articleId" required><option value="">Select guide</option>{data.articles.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        <label>Affiliate product (required for affiliate)<select className={input} name="productId"><option value="">None</option>{data.products.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Campaign type<select className={input} name="kind">{["affiliate", "sponsored_article", "local_business", "supplier", "manufacturer", "retailer", "equipment_rental", "workwear"].map((item) => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select></label>
        <label>Audience<select className={input} name="audience"><option value="both">Both</option><option value="contractors">Contractors</option><option value="homeowners">Homeowners</option></select></label>
        <label>Title<input className={input} name="title" maxLength={120} required /></label>
        <label>Specialty (optional exact match)<input className={input} name="specialty" maxLength={80} /></label>
        <label className="sm:col-span-2">Description<textarea className={input} name="description" maxLength={500} required /></label>
        <label>Starts (UTC)<input className={input} name="startsAt" type="date" required /></label>
        <label>Ends (UTC)<input className={input} name="endsAt" type="date" required /></label>
        <fieldset className="sm:col-span-2"><legend>Placements</legend>{[["job_board", "Job Board"], ["inspiration_feed", "Inspiration Feed"], ["product_guide", "Product guide"], ["homepage", "Homepage"]].map(([value, label]) => <label key={value} className="mr-3 inline-flex gap-1"><input type="checkbox" name="placements" value={value} />{label}</label>)}</fieldset>
        <button className={`${button} sm:col-span-2`} disabled={busy}>Create draft</button>
      </form>
      <p className="text-xs text-slate-500">Impressions require 50% visibility for one second. Counts are browser measurements, not independently verified traffic.</p>
      {data.campaigns.map((campaign) => <article key={campaign.id} className="rounded-xl border bg-white p-4">
        <h3 className="font-bold">{campaign.title}</h3>
        <p className="mt-1 text-sm">{campaign.inquiry.companyName} · {campaign.article.title} · {campaign.status} {campaign.enabled ? "· enabled" : "· paused"}</p>
        <p className="mt-1 text-sm">{campaign.startsAt.slice(0, 10)} to {campaign.endsAt.slice(0, 10)} UTC</p>
        <p className="mt-1 text-sm">Impressions: {data.metrics[campaign.id]?.impression ?? "0"} · Clicks: {data.metrics[campaign.id]?.click ?? "0"} · Guide visits: {data.metrics[campaign.id]?.article_visit ?? "0"} · Affiliate clicks: {data.metrics[campaign.id]?.outbound_click ?? "0"}</p>
        <form onSubmit={(event) => action(event, campaign.id)} className="mt-3 space-y-2 text-sm">
          <label className="block">Action<select className={input} name="action">{campaign.status === "draft" ? <><option value="approve">Approve</option><option value="reject">Reject</option></> : <><option value="pause">Pause</option><option value="activate">Activate</option></>}</select></label>
          <label className="block">Review note<input className={input} name="note" maxLength={1800} required /></label>
          <label className="block"><input type="checkbox" name="confirmed" /> I verified business eligibility, creative rights, guide disclosures and lead protections.</label>
          <button className={button} disabled={busy || campaign.status === "rejected"}>Apply action</button>
        </form>
      </article>)}
      {!data.campaigns.length && <p>No campaign drafts yet.</p>}
    </>}
  </section>;
}
