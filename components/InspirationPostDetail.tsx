"use client";

import { PhotoWithFallback } from "@/components/PhotoWithFallback";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Bookmark, Heart, MessageCircle, Send, Sparkles } from "lucide-react";
import InspirationShareButton from "@/components/InspirationShareButton";
import InspirationPhotoCarousel from "@/components/InspirationPhotoCarousel";
import InspirationPhotoViewer from "@/components/InspirationPhotoViewer";
import { trackEvent } from "@/components/GoogleAnalytics";
import BlogProductRecommendations from "@/components/BlogProductRecommendations";
import { INSPIRATION_CATEGORIES } from "@/lib/inspiration/constants";

interface PostDetail {
  id: string;
  slug: string;
  title: string;
  caption: string;
  category: string;
  contentType: string;
  imageAlt: string;
  imageUrl: string;
  images?: string[];
  aiGenerated: boolean;
  beforeAfter: boolean;
  comparisonAvailable?: boolean;
  relatedBlogSlug: string | null;
  publishedAt: string;
  creator: { id: string; name: string; profileUrl: string; verified: boolean };
  products: {
    id: string;
    name: string;
    merchant: string;
    category: string;
    trackingUrl: string;
    destinationUrl: string;
    description: string;
  }[];
  likeCount: number;
  commentCount: number;
  liked: boolean;
  saved: boolean;
  followingCreator: boolean;
  commentPermission: "allowed" | "sign-in" | "homeowner-only";
  comments: {
    id: string;
    body: string;
    createdAt: string;
    authorName: string;
  }[];
}

export default function InspirationPostDetail({ slug }: { slug: string }) {
  const [post, setPost] = useState<PostDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/api/inspiration/posts/${encodeURIComponent(slug)}`,
        { cache: "no-store" },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "This post could not be found.");
      setPost(data.post as PostDetail);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "This post could not be found.",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [slug]);

  const sendAction = async (
    action: "like" | "save" | "follow",
    active: boolean,
  ) => {
    if (!post) return;
    try {
      const response = await fetch(
        `/api/inspiration/posts/${encodeURIComponent(slug)}/actions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, active }),
        },
      );
      const data = await response.json();
      if (response.status === 401) {
        window.location.href = `/sign-in?redirect_url=${encodeURIComponent(window.location.pathname)}`;
        return;
      }
      if (!response.ok)
        throw new Error(data.error || "This action is unavailable.");
      setPost(
        (current) =>
          current && {
            ...current,
            ...(action === "like"
              ? { liked: active, likeCount: Number(data.count) || 0 }
              : {}),
            ...(action === "save" ? { saved: active } : {}),
            ...(action === "follow" ? { followingCreator: active } : {}),
          },
      );
    } catch (cause) {
      setMessage(
        cause instanceof Error ? cause.message : "This action is unavailable.",
      );
    }
  };

  const submitComment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!comment.trim()) return;
    setSubmitting(true);
    setMessage("");
    try {
      const response = await fetch(
        `/api/inspiration/posts/${encodeURIComponent(slug)}/comments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: comment }),
        },
      );
      const data = await response.json();
      if (response.status === 401) {
        window.location.href = `/sign-in?redirect_url=${encodeURIComponent(window.location.pathname + "#comments")}`;
        return;
      }
      if (!response.ok)
        throw new Error(data.error || "Your comment could not be posted.");
      setComment("");
      setMessage("Comment posted.");
      await load();
    } catch (cause) {
      setMessage(
        cause instanceof Error
          ? cause.message
          : "Your comment could not be posted.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading)
    return (
      <p role="status" className="py-16 text-center text-slate-600">
        Loading this inspiration…
      </p>
    );
  if (error || !post) {
    return (
      <div
        role="alert"
        className="mx-auto max-w-xl rounded-2xl border border-rose-100 bg-white p-8 text-center"
      >
        <p className="font-semibold text-slate-900">
          {error || "This post could not be found."}
        </p>
        <Link
          href="/feed"
          className="mt-4 inline-flex rounded-full bg-brand px-5 py-2.5 font-bold text-white"
        >
          Back to inspiration
        </Link>
      </div>
    );
  }

  const recommendationCategory = INSPIRATION_CATEGORIES.find(
    (category) => category.id === post.category,
  )?.id;

  return (
    <article className="mx-auto max-w-6xl overflow-hidden rounded-[1.7rem] border border-rose-100 bg-white shadow-sm">
      <div className="grid md:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
        <div className="relative bg-[#260611]">
          <InspirationPhotoCarousel images={post.images?.length ? post.images : [post.imageUrl]} alt={post.imageAlt} beforeAfter={post.comparisonAvailable === true} renderPhoto={(src, index) => <div className="relative aspect-[4/5] max-h-[85vh] min-h-[360px]">
          <PhotoWithFallback
            src={src}
            alt={index ? `${post.imageAlt}, photo ${index + 1}` : post.imageAlt}
            unoptimized
            priority
            sizes="(max-width: 768px) 100vw, 58vw"
            className={post.beforeAfter ? "object-contain" : "object-cover"}
          />
          {post.beforeAfter && (
            <span className="absolute bottom-4 left-4 rounded-full bg-[#260611]/85 px-3 py-1.5 text-xs font-bold text-white">
              Before &amp; after
            </span>
          )}
          {post.aiGenerated && (
            <span className="absolute left-4 top-4 rounded-full bg-[#260611]/85 px-3 py-1.5 text-xs font-bold text-white">
              <Sparkles size={14} className="mr-1 inline" />
              AI-generated concept
            </span>
          )}
          <InspirationPhotoViewer src={src} alt={post.imageAlt} />
          </div>} />
        </div>
        <div className="flex min-w-0 flex-col p-5 sm:p-8">
          {post.contentType === "sponsored" && (
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-brand">
              Sponsored
            </p>
          )}
          <Link
            href={post.creator.profileUrl}
            className="mb-4 w-fit font-bold text-slate-900 hover:text-brand"
          >
            {post.creator.name}
            {post.creator.verified ? (
              <span
                className="ml-1 text-brand"
                aria-label="Verified contractor"
              >
                ✓
              </span>
            ) : null}
          </Link>
          <h1 className="text-3xl font-black leading-tight text-[#260611] sm:text-4xl">
            {post.title}
          </h1>
          <p className="mt-4 whitespace-pre-line leading-7 text-slate-600">
            {post.caption}
          </p>
          {post.aiGenerated && (
            <p className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">
              This image is an AI-generated design concept, not a photograph of
              a finished project or an exact product image.
            </p>
          )}

          {post.products.map((product) => (
            <section
              key={product.id}
              className="mt-6 rounded-2xl border border-rose-100 bg-[#fff8fb] p-4"
            >
              <p className="text-xs font-bold uppercase tracking-wide text-brand">
                Featured product
              </p>
              <h2 className="mt-1 text-lg font-bold text-slate-900">
                {product.name}
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                {product.description}
              </p>
              <p className="mt-3 text-xs text-slate-600">
                As an Amazon Associate I earn from qualifying purchases.
              </p>
              <a
                href={product.trackingUrl}
                target="_blank"
                rel="sponsored nofollow noopener"
                onClick={() =>
                  trackEvent("affiliate_outbound_click", {
                    product_id: product.id,
                    surface: "inspiration_post",
                  })
                }
                className="mt-3 inline-flex rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-dark"
              >
                Shop on Amazon.ca
              </a>
            </section>
          ))}
          {post.products.length === 0 && recommendationCategory && (
            <BlogProductRecommendations
              category={recommendationCategory}
              surface="inspiration_category"
            />
          )}

          <div className="mt-6 flex flex-wrap items-center gap-2 border-y border-rose-50 py-4">
            <button
              type="button"
              onClick={() => void sendAction("like", !post.liked)}
              aria-pressed={post.liked}
              className={`inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold ${post.liked ? "bg-rose-50 text-brand" : "text-slate-600 hover:bg-rose-50"}`}
            >
              <Heart
                size={18}
                fill={post.liked ? "currentColor" : "none"}
                aria-hidden="true"
              />
              {post.likeCount}
            </button>
            <a
              href="#comments"
              className="inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold text-slate-600 hover:bg-rose-50"
            >
              <MessageCircle size={18} aria-hidden="true" />
              {post.commentCount}
            </a>
            <button
              type="button"
              onClick={() => void sendAction("save", !post.saved)}
              aria-pressed={post.saved}
              className="inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold text-slate-600 hover:bg-rose-50"
            >
              <Bookmark
                size={18}
                fill={post.saved ? "currentColor" : "none"}
                aria-hidden="true"
              />
              {post.saved ? "Saved" : "Save"}
            </button>
            <button
              type="button"
              onClick={() => void sendAction("follow", !post.followingCreator)}
              className="min-h-10 rounded-full px-3 text-sm font-semibold text-slate-600 hover:bg-rose-50"
            >
              {post.followingCreator ? "Following" : "Follow"}
            </button>
            <InspirationShareButton
              title={post.title}
              description={post.caption}
              imageUrl={post.imageUrl}
              shareUrl={`/feed/${encodeURIComponent(post.slug)}`}
            />
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {post.relatedBlogSlug && (
              <Link
                href={`/blog/${encodeURIComponent(post.relatedBlogSlug)}`}
                className="rounded-full border border-rose-100 px-4 py-2 text-sm font-bold text-brand hover:bg-rose-50"
              >
                Read the full guide
              </Link>
            )}
            <Link
              href="/"
              className="rounded-full bg-brand px-4 py-2 text-sm font-bold text-white hover:bg-brand-dark"
            >
              Get an estimate
            </Link>
            <Link
              href="/visualizer"
              className="rounded-full border border-rose-100 px-4 py-2 text-sm font-bold text-brand hover:bg-rose-50"
            >
              See this style
            </Link>
            <Link
              href="/create-lead"
              className="rounded-full border border-rose-100 px-4 py-2 text-sm font-bold text-brand hover:bg-rose-50"
            >
              Post a project
            </Link>
            <Link
              href="/contractor/jobs"
              className="rounded-full border border-rose-100 px-4 py-2 text-sm font-bold text-brand hover:bg-rose-50"
            >
              Find contractor bids
            </Link>
          </div>

          <section id="comments" className="mt-8">
            <h2 className="text-lg font-bold text-[#260611]">Comments</h2>
            {post.commentPermission === "allowed" ? (
              <form onSubmit={submitComment} className="mt-3 flex gap-2">
                <label className="sr-only" htmlFor="inspiration-comment">
                  Add a comment
                </label>
                <input
                  id="inspiration-comment"
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  maxLength={1000}
                  placeholder="Share a helpful idea (no contact details or links)"
                  className="min-h-11 min-w-0 flex-1 rounded-xl border border-rose-100 px-4 text-sm outline-none focus:border-brand"
                />
                <button
                  type="submit"
                  disabled={submitting || !comment.trim()}
                  aria-label="Post comment"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-bold text-white disabled:opacity-50"
                >
                  <Send size={16} aria-hidden="true" />
                  Post
                </button>
              </form>
            ) : post.commentPermission === "sign-in" ? (
              <p className="mt-3 text-sm text-slate-600">
                <Link
                  href={`/sign-in?redirect_url=${encodeURIComponent(`/feed/${slug}#comments`)}`}
                  className="font-bold text-brand hover:underline"
                >
                  Sign in
                </Link>{" "}
                with a homeowner account to comment.
              </p>
            ) : (
              <p className="mt-3 text-sm text-slate-600">
                Commenting requires an active homeowner account without a
                contractor profile.
              </p>
            )}
            {message && (
              <p role="status" className="mt-2 text-sm text-brand">
                {message}
              </p>
            )}
            <div className="mt-4 max-h-80 space-y-3 overflow-y-auto">
              {post.comments.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl bg-[#fffafc] px-4 py-3"
                >
                  <p className="text-sm font-bold text-slate-800">
                    {item.authorName}
                  </p>
                  <p className="mt-1 whitespace-pre-line text-sm text-slate-600">
                    {item.body}
                  </p>
                </div>
              ))}
              {post.comments.length === 0 && (
                <p className="text-sm text-slate-500">
                  Be the first to share a helpful comment.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </article>
  );
}
