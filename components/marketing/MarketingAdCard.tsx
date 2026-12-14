"use client";

import { useEffect, useRef, useState } from "react";
import { marketingAdHref, recordMarketingEvent, type MarketingAd, type MarketingAdContext } from "@/lib/marketing/client";

export function useMarketingAd(context: MarketingAdContext, excludeSlug?: string) {
  const [result, setResult] = useState<{ ad: MarketingAd; frequency: number } | null>(null);
  useEffect(() => {
    setResult(null);
    if (process.env.NEXT_PUBLIC_MARKETING_ADS_ENABLED !== "true") return;
    const controller = new AbortController();
    const query = new URLSearchParams({ placement: context.placement });
    if (context.specialty) query.set("specialty", context.specialty);
    if (excludeSlug) query.set("excludeSlug", excludeSlug);
    fetch(`/api/marketing/placement?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Promotion request failed (${response.status}).`);
        return response.json() as Promise<{ ad: MarketingAd | null; frequency?: number }>;
      })
      .then((value) => {
        const frequency = value.frequency;
        if (!controller.signal.aborted && value.ad && typeof frequency === "number" && Number.isInteger(frequency) && frequency >= 6 && frequency <= 8) {
          setResult({ ad: value.ad, frequency });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) console.error("[MARKETING] Unable to load promotion", error);
      });
    return () => controller.abort();
  }, [context.placement, context.specialty, excludeSlug]);
  return result;
}

export default function MarketingAdCard({ ad, context, onUnavailable }: { ad: MarketingAd; context: MarketingAdContext; onUnavailable?: () => void }) {
  const element = useRef<HTMLElement>(null);
  const impressionId = useRef<string | null>(null);
  const recorded = useRef(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const target = element.current;
    if (!target || !loaded || failed || recorded.current || !("IntersectionObserver" in window)) return;
    let visible = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const update = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (visible && document.visibilityState === "visible" && !recorded.current) {
        timer = setTimeout(() => {
          recorded.current = true;
          impressionId.current ||= crypto.randomUUID();
          recordMarketingEvent("impression", ad.id, context, {}, impressionId.current);
        }, 1000);
      }
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting && entry.intersectionRatio >= 0.5);
      update();
    }, { threshold: [0, 0.5] });
    observer.observe(target);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
      if (timer) clearTimeout(timer);
    };
  }, [ad.id, context.placement, context.specialty, failed, loaded]);
  if (failed) return null;
  return (
    <aside ref={element} aria-label={ad.label} className="overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-sm">
      <div className="px-4 py-3"><p className="text-xs font-bold uppercase tracking-wide text-brand">{ad.label}</p><p className="mt-1 text-xs text-slate-500">QuoteXbert product guide</p></div>
      <a href={marketingAdHref(ad, context)} onClick={() => recordMarketingEvent("click", ad.id, context)} className="block">
        <img src={ad.imageUrl} alt="" className="aspect-[4/3] w-full object-cover" loading="lazy" decoding="async" onLoad={() => setLoaded(true)} onError={() => { console.error("[MARKETING] Promotion image could not be loaded"); setFailed(true); onUnavailable?.(); }} />
        <div className="p-4"><h2 className="text-lg font-bold text-slate-900">{ad.title}</h2><p className="mt-2 text-sm leading-6 text-slate-700">{ad.description}</p><span className="mt-3 inline-block text-sm font-bold text-brand">Read the guide →</span></div>
      </a>
      <p className="px-4 pb-4 text-xs leading-5 text-slate-500">{ad.disclosure}</p>
    </aside>
  );
}
