import type { Metadata } from "next";
import Link from "next/link";
import InspirationFeed from "@/components/InspirationFeed";
import FeedHeaderSettings from "@/components/FeedHeaderSettings";

export const metadata: Metadata = {
  title: "Renovation Inspiration Feed",
  description:
    "Explore homeowner projects, completed renovations, design ideas and practical guides from the QuoteXbert community.",
  alternates: { canonical: "/feed" },
  openGraph: {
    title: "Renovation Inspiration | QuoteXbert",
    description:
      "Get inspired by renovations, ideas and practical homeowner guides.",
    url: "/feed",
    images: [
      {
        url: "/og-image.png?v=qx-brand-1",
        width: 1200,
        height: 630,
        alt: "QuoteXbert renovation inspiration",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Renovation Inspiration | QuoteXbert",
    description: "Explore renovation ideas and real projects.",
    images: ["/twitter-image.png?v=qx-brand-1"],
  },
};

export default function FeedPage() {
  return (
    <main
      data-inspiration-feed-root
      className="min-h-screen bg-[#fffafc] px-4 pb-16 pt-5 sm:px-6 sm:pt-8"
    >
      <div className="mx-auto mb-5 max-w-[600px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">
              QuoteXbert Inspiration
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-ink-900 sm:text-3xl">
              Inspiration
            </h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <FeedHeaderSettings />
            <Link
              href="/feed/submit"
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-brand px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-brand-dark"
            >
              Create post
            </Link>
          </div>
        </div>
      </div>
      <InspirationFeed />
    </main>
  );
}
