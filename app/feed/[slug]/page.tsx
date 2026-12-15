import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { isInspirationFeedEnabled } from "@/lib/inspiration/feature-flags";
import InspirationPostDetail from "@/components/InspirationPostDetail";
import {
  reviewedInspirationImageWhere,
  safeInspirationText,
} from "@/lib/inspiration/safety";

interface FeedPostPageProps {
  params: { slug: string };
}

export async function generateMetadata({
  params,
}: FeedPostPageProps): Promise<Metadata> {
  const baseUrl = process.env.NEXT_PUBLIC_URL || "https://www.quotexbert.com";
  if (!isInspirationFeedEnabled())
    return { title: "Renovation Inspiration | QuoteXbert" };
  try {
    const post = await prisma.inspirationPost.findFirst({
      where: {
        slug: params.slug,
        status: "published",
        publishedAt: { not: null },
        ...reviewedInspirationImageWhere,
      },
      select: {
        slug: true,
        title: true,
        caption: true,
        imageAlt: true,
        aiGenerated: true,
      },
    });
    if (!post) return { title: "Renovation Inspiration | QuoteXbert" };
    const description = safeInspirationText(
      post.caption,
      "Renovation inspiration on QuoteXbert.",
    ).slice(0, 180);
    const title = safeInspirationText(post.title, "Renovation inspiration");
    const imageAlt = safeInspirationText(
      post.imageAlt,
      "Renovation inspiration",
    );
    const url = `${baseUrl.replace(/\/+$/, "")}/feed/${encodeURIComponent(post.slug)}`;
    const image = `${baseUrl.replace(/\/+$/, "")}/api/inspiration/posts/${encodeURIComponent(post.slug)}/image`;
    return {
      title,
      description,
      alternates: { canonical: url },
      openGraph: {
        type: "article",
        title,
        description,
        url,
        siteName: "QuoteXbert",
        locale: "en_CA",
        images: [{ url: image, width: 1200, height: 1500, alt: imageAlt }],
      },
      twitter: {
        card: "summary_large_image",
        title,
        description,
        images: [image],
      },
      ...(post.aiGenerated
        ? { other: { "article:tag": "AI-generated concept" } }
        : {}),
    };
  } catch {
    return { title: "Renovation Inspiration | QuoteXbert" };
  }
}

export default async function InspirationPostPage({
  params,
}: FeedPostPageProps) {
  if (!isInspirationFeedEnabled()) {
    return (
      <main className="min-h-screen bg-[#fffafc] px-4 py-16">
        <p className="mx-auto max-w-2xl rounded-2xl bg-white p-8 text-center text-slate-700">
          The inspiration feed is not enabled yet.
        </p>
      </main>
    );
  }
  const post = await prisma.inspirationPost
    .findFirst({
      where: {
        slug: params.slug,
        status: "published",
        publishedAt: { not: null },
        ...reviewedInspirationImageWhere,
      },
      select: { id: true },
    })
    .catch(() => null);
  if (!post) notFound();

  return (
    <main className="min-h-screen bg-[#fffafc] px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto mb-5 max-w-6xl">
        <Link
          href="/feed"
          className="text-sm font-bold text-brand hover:underline"
        >
          ← Back to inspiration
        </Link>
      </div>
      <InspirationPostDetail slug={params.slug} />
    </main>
  );
}
