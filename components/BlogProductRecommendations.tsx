"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { trackEvent } from "@/components/GoogleAnalytics";
import type { InspirationCategory } from "@/lib/inspiration/constants";
import { readMarketingAdContext, recordMarketingEvent } from "@/lib/marketing/client";

interface Product {
  id: string;
  name: string;
  merchant: string;
  category: string;
  description: string;
  trackingUrl: string;
}

interface RecommendationResponse {
  products: Product[];
  feedPost: { slug: string; title: string } | null;
  disclosure: string;
}

type RecommendationProps =
  | { slug: string; category?: never; surface?: "blog" }
  | { category: InspirationCategory; slug?: never; surface: "visualizer" | "saved_project" | "inspiration_category" };

export default function BlogProductRecommendations(props: RecommendationProps) {
  const [data, setData] = useState<RecommendationResponse | null>(null);
  const surface = props.surface ?? "blog";
  const endpoint = props.category
    ? `/api/inspiration/products?category=${encodeURIComponent(props.category)}`
    : `/api/blog/${encodeURIComponent(props.slug)}/products`;

  useEffect(() => {
    let active = true;
    setData(null);
    fetch(endpoint)
      .then(async (response) => {
        if (response.status === 404) return null;
        if (!response.ok)
          throw new Error("Unable to load blog recommendations");
        const result = (await response.json()) as RecommendationResponse;
        if (active) setData(result);
        return result;
      })
      .catch((error: unknown) => {
        console.error("[BLOG_PRODUCTS] Failed to load recommendations", error);
      });
    return () => {
      active = false;
    };
  }, [endpoint]);

  if (!data || (!data.products.length && !data.feedPost)) return null;
  return (
    <aside
      className="mt-10 rounded-2xl border border-rose-100 bg-[#fff8fb] p-5 sm:p-6"
      aria-label="Related renovation inspiration and products"
    >
      {data.feedPost && (
        <Link
          href={`/feed/${encodeURIComponent(data.feedPost.slug)}`}
          className="mb-5 inline-flex font-bold text-brand hover:underline"
        >
          ← See related inspiration: {data.feedPost.title}
        </Link>
      )}
      {data.products.length > 0 && (
        <>
          <h2 className="text-xl font-black text-[#260611]">
            Related products and materials
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            These approved recommendations may help you compare options. Check
            current product details and suitability before buying.
          </p>
          <div className="mt-4 grid gap-3">
            {data.products.map((product) => (
              <div
                key={product.id}
                className="rounded-xl border border-rose-100 bg-white p-4"
              >
                <h3 className="font-bold text-slate-900">{product.name}</h3>
                <p className="mt-1 text-xs font-semibold text-brand">
                  {product.category} · {product.merchant}
                </p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {product.description}
                </p>
                <a
                  href={product.trackingUrl}
                  target="_blank"
                  rel="sponsored nofollow noopener"
                  onClick={() => {
                    trackEvent("affiliate_outbound_click", {
                      product_id: product.id,
                      surface,
                    });
                    const context = props.slug ? readMarketingAdContext() : null;
                    if (context && props.slug) recordMarketingEvent("outbound_click", context.campaignId, context, { articleSlug: props.slug, productId: product.id });
                  }}
                  className="mt-3 inline-flex rounded-full bg-brand px-4 py-2 text-sm font-bold text-white hover:bg-brand-dark"
                >
                  Shop on Amazon.ca
                </a>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-slate-500">{data.disclosure}</p>
        </>
      )}
    </aside>
  );
}
