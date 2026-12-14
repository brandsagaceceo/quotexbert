"use client";

import MarketingAdCard, { useMarketingAd } from "@/components/marketing/MarketingAdCard";
import type { MarketingAdContext } from "@/lib/marketing/client";

export default function MarketingSinglePlacement({ placement, excludeSlug }: { placement: "homepage" | "product_guide"; excludeSlug?: string }) {
  const context: MarketingAdContext = { placement, specialty: null };
  const promotion = useMarketingAd(context, excludeSlug);
  if (!promotion) return null;
  return <div className="mx-auto my-8 w-full max-w-[600px] px-4"><MarketingAdCard key={promotion.ad.id} ad={promotion.ad} context={context} /></div>;
}
