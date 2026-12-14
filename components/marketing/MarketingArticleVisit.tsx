"use client";

import { useEffect, useRef } from "react";
import { readMarketingAdContext, recordMarketingEvent } from "@/lib/marketing/client";

export default function MarketingArticleVisit({ slug }: { slug: string }) {
  const eventId = useRef<{ slug: string; id: string } | null>(null);
  useEffect(() => {
    const context = readMarketingAdContext();
    if (!context) return;
    if (eventId.current?.slug !== slug) eventId.current = { slug, id: crypto.randomUUID() };
    recordMarketingEvent("article_visit", context.campaignId, context, { articleSlug: slug }, eventId.current.id);
  }, [slug]);
  return null;
}
