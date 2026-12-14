"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import type { CampaignMetrics } from "@/lib/marketing/metrics";

type Campaign = { id: string; title: string; status: string; enabled: boolean; startsAt: string; endsAt: string };

export default function MarketingCampaignDashboard() {
  const { isSignedIn, authUser } = useAuth();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [metrics, setMetrics] = useState<Record<string, CampaignMetrics>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setCampaigns([]); setMetrics({}); setError("");
    if (!isSignedIn) return;
    setLoading(true);
    const controller = new AbortController();
    fetch("/api/marketing/campaigns", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Unable to load campaign reporting.");
        return response.json() as Promise<{ campaigns: Campaign[]; metrics: Record<string, CampaignMetrics> }>;
      })
      .then((result) => { if (!controller.signal.aborted) { setCampaigns(result.campaigns); setMetrics(result.metrics); } })
      .catch((reason: unknown) => { if (!controller.signal.aborted) { console.error("[MARKETING] Campaign reporting failed", reason); setError("Unable to load campaign reporting."); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [isSignedIn, authUser?.id]);

  if (!isSignedIn) return null;
  return <section className="mt-6 rounded-xl bg-slate-50 p-4">
    <h3 className="font-bold text-slate-900">Your campaigns</h3>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {loading && <p className="mt-2 text-sm text-slate-600">Loading campaigns…</p>}
    {!loading && !error && campaigns.length === 0 && <p className="mt-2 text-sm text-slate-600">No campaigns yet.</p>}
    {campaigns.map((campaign) => <div key={campaign.id} className="mt-3 border-t border-slate-200 pt-3 text-sm text-slate-700">
      <p className="font-semibold">{campaign.title} · {campaign.status} {campaign.enabled ? "· enabled" : "· paused"}</p>
      <p>{campaign.startsAt.slice(0, 10)} to {campaign.endsAt.slice(0, 10)} UTC</p>
      <p>Impressions: {metrics[campaign.id]?.impression ?? "0"} · Clicks: {metrics[campaign.id]?.click ?? "0"} · Guide visits: {metrics[campaign.id]?.article_visit ?? "0"} · Affiliate clicks: {metrics[campaign.id]?.outbound_click ?? "0"}</p>
    </div>)}
    <p className="mt-3 text-xs text-slate-500">Impressions require 50% visibility for one second. These browser measurements are not independently verified traffic.</p>
  </section>;
}
