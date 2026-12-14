"use client";

export type MarketingAd = {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  href: string;
  label: string;
  disclosure: string;
};
export type MarketingAdContext = {
  placement: "job_board" | "inspiration_feed" | "product_guide" | "homepage";
  specialty: string | null;
};

export function marketingAdHref(ad: MarketingAd, context: MarketingAdContext): string {
  const query = new URLSearchParams({ qx_campaign: ad.id, qx_placement: context.placement });
  if (context.specialty) query.set("qx_specialty", context.specialty);
  return `${ad.href}?${query.toString()}`;
}

export function readMarketingAdContext(): (MarketingAdContext & { campaignId: string }) | null {
  const query = new URLSearchParams(window.location.search);
  const campaignId = query.get("qx_campaign");
  const placement = query.get("qx_placement");
  const specialty = query.get("qx_specialty");
  if (!campaignId || campaignId.length > 100 ||
      (placement !== "job_board" && placement !== "inspiration_feed" && placement !== "product_guide" && placement !== "homepage") ||
      (specialty && specialty.length > 80)) return null;
  return { campaignId, placement, specialty };
}

export function recordMarketingEvent(
  event: "impression" | "click" | "article_visit" | "outbound_click",
  campaignId: string,
  context: MarketingAdContext,
  extra: { articleSlug?: string; productId?: string } = {},
  eventId = crypto.randomUUID(),
) {
  void fetch("/api/marketing/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event, eventId, campaignId, ...context, ...extra }),
    keepalive: true,
  }).then((response) => {
    if (!response.ok) console.error("[MARKETING] Measurement failed", response.status);
  }).catch((error: unknown) => console.error("[MARKETING] Measurement failed", error));
}
