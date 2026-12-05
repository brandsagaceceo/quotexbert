import type { Metadata } from "next";
import Link from "next/link";
import InspirationFeed from "@/components/InspirationFeed";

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
    <main className="min-h-screen bg-neutral-50 px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      <div className="mx-auto mb-7 max-w-6xl">
        <p className="text-sm font-black uppercase tracking-[0.18em] text-brand">
          QuoteXbert Inspiration
        </p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-4xl font-black tracking-tight text-ink-900 sm:text-5xl">
              Ideas for your next room
            </h1>
            <p className="mt-3 max-w-2xl text-base leading-7 text-slate-600">
              Browse completed projects and thoughtful design ideas. Find a
              style, learn what to consider, and take the next renovation step.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/feed/blocked"
              className="rounded-full border border-brand/20 bg-white px-4 py-3 text-sm font-bold text-brand hover:bg-brand/5"
            >
              Blocked creators
            </Link>
            <Link
              href="/feed/submit"
              className="rounded-full bg-brand px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-brand-dark"
            >
              Share a project
            </Link>
          </div>
        </div>
      </div>
      <InspirationFeed />
    </main>
  );
}
