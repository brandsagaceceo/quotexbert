"use client";

import { PhotoWithFallback } from "@/components/PhotoWithFallback";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bookmark, Heart, MessageCircle, Sparkles } from "lucide-react";
import { INSPIRATION_CATEGORIES } from "@/lib/inspiration/constants";
import { getInspirationPostImageHref } from "@/lib/inspiration/links";
import InspirationShareButton from "@/components/InspirationShareButton";
import { trackEvent } from "@/components/GoogleAnalytics";

interface FeedPost {
  id: string;
  slug: string;
  title: string;
  caption: string;
  category: string;
  contentType: string;
  imageAlt: string;
  imageUrl: string;
  aiGenerated: boolean;
  beforeAfter: boolean;
  relatedBlogSlug: string | null;
  publishedAt: string;
  creator: { id: string; name: string; profileUrl: string; verified: boolean };
  products: {
    id: string;
    name: string;
    merchant: string;
    category: string;
    trackingUrl: string;
    description: string;
  }[];
  likeCount: number;
  commentCount: number;
  liked: boolean;
  saved: boolean;
  followingCreator: boolean;
}

interface InspirationFeedProps {
  creatorId?: string;
  compact?: boolean;
}

const REPORT_REASONS = [
  { value: "spam", label: "Spam or misleading content" },
  { value: "contact_information", label: "Personal contact information" },
  { value: "privacy", label: "Privacy concern" },
  { value: "copyright", label: "Copyright concern" },
  { value: "other", label: "Something else" },
] as const;

export default function InspirationFeed({
  creatorId,
  compact = false,
}: InspirationFeedProps) {
  const [category, setCategory] = useState("all");
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [message, setMessage] = useState("");
  const [reportingPostId, setReportingPostId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reportDetails, setReportDetails] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);
  const requestId = useRef(0);

  const load = useCallback(
    async (nextCursor?: string, replace = false) => {
      const id = ++requestId.current;
      replace ? setLoading(true) : setLoadingMore(true);
      setError("");
      try {
        const params = new URLSearchParams({ category });
        if (nextCursor) params.set("cursor", nextCursor);
        if (creatorId) params.set("creator", creatorId);
        const response = await fetch(`/api/inspiration/posts?${params}`, {
          cache: "no-store",
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "The inspiration feed is unavailable.");
        if (id !== requestId.current) return;
        const nextPosts = Array.isArray(data.posts)
          ? (data.posts as FeedPost[])
          : [];
        setPosts((current) =>
          replace ? nextPosts : [...current, ...nextPosts],
        );
        setCursor(typeof data.nextCursor === "string" ? data.nextCursor : null);
        setHasMore(Boolean(data.nextCursor));
      } catch (cause) {
        if (id === requestId.current)
          setError(
            cause instanceof Error
              ? cause.message
              : "The inspiration feed is unavailable.",
          );
      } finally {
        if (id === requestId.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [category, creatorId],
  );

  useEffect(() => {
    setPosts([]);
    setCursor(null);
    void load(undefined, true);
  }, [load]);

  const updatePost = (postId: string, update: Partial<FeedPost>) => {
    setPosts((current) =>
      current.map((post) =>
        post.id === postId ? { ...post, ...update } : post,
      ),
    );
  };

  const requireSignIn = () => {
    window.location.href = `/sign-in?redirect_url=${encodeURIComponent(window.location.pathname + window.location.search)}`;
  };

  const action = async (
    post: FeedPost,
    name: "like" | "save" | "follow",
    active: boolean,
  ) => {
    try {
      const response = await fetch(
        `/api/inspiration/posts/${encodeURIComponent(post.slug)}/actions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: name, active }),
        },
      );
      const data = await response.json();
      if (response.status === 401) return requireSignIn();
      if (!response.ok)
        throw new Error(data.error || "This action is unavailable.");
      if (name === "like")
        updatePost(post.id, {
          liked: active,
          likeCount: Number(data.count) || 0,
        });
      if (name === "save") updatePost(post.id, { saved: active });
      if (name === "follow") updatePost(post.id, { followingCreator: active });
    } catch (cause) {
      setMessage(
        cause instanceof Error ? cause.message : "This action is unavailable.",
      );
    }
  };

  const report = async (post: FeedPost) => {
    if (!reportReason || submittingReport) return;
    setSubmittingReport(true);
    try {
      const response = await fetch(
        `/api/inspiration/posts/${encodeURIComponent(post.slug)}/actions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "report",
            reason: reportReason,
            details: reportDetails.trim(),
          }),
        },
      );
      const data = await response.json();
      if (response.status === 401) return requireSignIn();
      if (!response.ok)
        throw new Error(data.error || "Unable to submit your report.");
      setReportingPostId(null);
      setReportReason("");
      setReportDetails("");
      setMessage("Thanks. Your report has been sent for review.");
    } catch (cause) {
      setMessage(
        cause instanceof Error
          ? cause.message
          : "Unable to submit your report.",
      );
    } finally {
      setSubmittingReport(false);
    }
  };

  const blockCreator = async (post: FeedPost) => {
    if (
      !window.confirm(
        `Block ${post.creator.name}? Their posts and comments will be hidden from your feed.`,
      )
    )
      return;
    try {
      const response = await fetch(
        `/api/inspiration/posts/${encodeURIComponent(post.slug)}/actions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "block" }),
        },
      );
      const data = await response.json();
      if (response.status === 401) return requireSignIn();
      if (!response.ok)
        throw new Error(data.error || "Unable to block this creator.");
      setPosts((current) =>
        current.filter((item) => item.creator.id !== post.creator.id),
      );
      setMessage(
        "Creator blocked. Manage blocked accounts from the feed page.",
      );
    } catch (cause) {
      setMessage(
        cause instanceof Error
          ? cause.message
          : "Unable to block this creator.",
      );
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl">
      {!creatorId && !compact && (
        <div className="sticky top-[64px] z-20 -mx-4 mb-6 overflow-x-auto bg-[#fffafc]/95 px-4 py-3 backdrop-blur sm:top-[70px] sm:mx-0 sm:rounded-2xl">
          <div
            className="flex min-w-max gap-2"
            role="group"
            aria-label="Filter inspiration posts"
          >
            <CategoryButton
              active={category === "all"}
              onClick={() => setCategory("all")}
            >
              For you
            </CategoryButton>
            {INSPIRATION_CATEGORIES.map((item) => (
              <CategoryButton
                key={item.id}
                active={category === item.id}
                onClick={() => setCategory(item.id)}
              >
                {item.label}
              </CategoryButton>
            ))}
          </div>
        </div>
      )}

      {message && (
        <p
          role="status"
          className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-brand"
        >
          {message}
        </p>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-white p-6 text-center"
        >
          <p className="font-semibold text-slate-900">{error}</p>
          <button
            type="button"
            onClick={() => void load(undefined, true)}
            className="mt-3 rounded-full bg-brand px-5 py-2 text-sm font-bold text-white"
          >
            Try again
          </button>
        </div>
      )}
      {!error && loading && (
        <p role="status" className="py-12 text-center text-slate-600">
          Loading renovation inspiration…
        </p>
      )}
      {!loading && !error && posts.length === 0 && (
        <div className="rounded-3xl border border-rose-100 bg-white px-6 py-14 text-center shadow-sm">
          <Sparkles
            className="mx-auto mb-4 text-brand"
            size={32}
            aria-hidden="true"
          />
          <h2 className="text-xl font-bold text-slate-900">
            Your next idea starts here
          </h2>
          <p className="mx-auto mt-2 max-w-md text-slate-600">
            Approved renovation inspiration will appear here. Share a finished
            project or browse the guides while the community grows.
          </p>
          <Link
            href="/feed/submit"
            className="mt-5 inline-flex rounded-full bg-brand px-5 py-3 font-bold text-white hover:bg-brand-dark"
          >
            Share a project
          </Link>
        </div>
      )}

      <div className="space-y-7">
        {posts.map((post) => (
          <article
            key={post.id}
            className="mx-auto max-w-2xl overflow-hidden rounded-[1.7rem] border border-rose-100 bg-white shadow-sm sm:shadow-md"
          >
            <Link
              href={getInspirationPostImageHref(post)}
              className="group relative block aspect-[4/5] overflow-hidden bg-[#260611]"
              aria-label={
                post.contentType === "featured_product" && post.relatedBlogSlug
                  ? `Read the guide for ${post.title}`
                  : `Open ${post.title}`
              }
            >
              <PhotoWithFallback
                src={post.imageUrl}
                alt={post.imageAlt}
                unoptimized
                sizes="(max-width: 672px) 100vw, 672px"
                sourceSet={`${post.imageUrl.replace("?variant=feed", "?variant=feed-small")} 1x, ${post.imageUrl} 2x`}
                className={
                  post.beforeAfter
                    ? "object-contain"
                    : "object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                }
              />
              <span className="absolute left-4 top-4 rounded-full bg-[#260611]/85 px-3 py-1.5 text-xs font-bold text-white">
                {post.aiGenerated
                  ? "AI concept"
                  : post.beforeAfter
                    ? "Before & after"
                    : categoryLabel(post.category)}
              </span>
            </Link>
            <div className="flex min-w-0 flex-col p-5 sm:p-7">
                <div className="mb-5 flex items-center justify-between gap-3">
                  <Link
                    href={post.creator.profileUrl}
                    className="min-w-0 truncate font-bold text-slate-900 hover:text-brand"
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
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-expanded={reportingPostId === post.id}
                      aria-controls={
                        reportingPostId === post.id
                          ? `report-form-${post.id}`
                          : undefined
                      }
                      disabled={submittingReport}
                      onClick={() => {
                        setMessage("");
                        if (reportingPostId === post.id) {
                          setReportingPostId(null);
                          setReportReason("");
                          setReportDetails("");
                        } else {
                          setReportingPostId(post.id);
                          setReportReason("");
                          setReportDetails("");
                        }
                      }}
                      className="rounded-full px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-rose-50 hover:text-brand"
                    >
                      {reportingPostId === post.id ? "Cancel report" : "Report"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void blockCreator(post)}
                      className="rounded-full px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-rose-50 hover:text-brand"
                    >
                      Block
                    </button>
                  </div>
                </div>
                {reportingPostId === post.id && (
                  <form
                    id={`report-form-${post.id}`}
                    onSubmit={(event) => {
                      event.preventDefault();
                      void report(post);
                    }}
                    className="mb-5 rounded-2xl border border-rose-100 bg-[#fff8fb] p-4"
                  >
                    <h3 className="font-bold text-slate-900">
                      Report this post
                    </h3>
                    <label
                      htmlFor={`report-reason-${post.id}`}
                      className="mt-3 block text-sm font-semibold text-slate-700"
                    >
                      Reason
                    </label>
                    <select
                      id={`report-reason-${post.id}`}
                      required
                      value={reportReason}
                      onChange={(event) => setReportReason(event.target.value)}
                      className="mt-1 min-h-11 w-full rounded-xl border border-rose-200 bg-white px-3 text-sm text-slate-900"
                    >
                      <option value="" disabled>
                        Choose a reason
                      </option>
                      {REPORT_REASONS.map((reason) => (
                        <option key={reason.value} value={reason.value}>
                          {reason.label}
                        </option>
                      ))}
                    </select>
                    <label
                      htmlFor={`report-details-${post.id}`}
                      className="mt-3 block text-sm font-semibold text-slate-700"
                    >
                      Additional details (optional)
                    </label>
                    <textarea
                      id={`report-details-${post.id}`}
                      value={reportDetails}
                      onChange={(event) => setReportDetails(event.target.value)}
                      maxLength={1000}
                      rows={3}
                      className="mt-1 w-full resize-y rounded-xl border border-rose-200 bg-white p-3 text-sm text-slate-900"
                    />
                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        disabled={submittingReport}
                        onClick={() => {
                          setReportingPostId(null);
                          setReportReason("");
                          setReportDetails("");
                        }}
                        className="min-h-11 rounded-full border border-rose-200 px-4 text-sm font-semibold text-slate-700 disabled:opacity-60"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={!reportReason || submittingReport}
                        className="min-h-11 rounded-full bg-brand px-4 text-sm font-bold text-white disabled:opacity-60"
                      >
                        {submittingReport ? "Sending…" : "Submit report"}
                      </button>
                    </div>
                  </form>
                )}
                <h2 className="text-2xl font-black leading-tight text-[#260611] sm:text-3xl">
                  <Link
                    href={`/feed/${encodeURIComponent(post.slug)}`}
                    className="hover:text-brand"
                  >
                    {post.title}
                  </Link>
                </h2>
                <p className="mt-3 whitespace-pre-line text-sm leading-6 text-slate-600 sm:text-base">
                  {post.caption}
                </p>

                {post.products.length > 0 && (
                  <div className="mt-5 rounded-2xl bg-[#fff8fb] p-4">
                    <p className="text-xs font-bold uppercase tracking-wide text-brand">
                      Featured product
                    </p>
                    <p className="mt-1 font-bold text-slate-900">
                      {post.products[0]?.name}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      {post.products[0]?.description}
                    </p>
                    <p className="mt-2 text-xs text-slate-500">
                      As an Amazon Associate I earn from qualifying purchases.
                    </p>
                    <a
                      href={post.products[0]?.trackingUrl}
                      target="_blank"
                      rel="sponsored nofollow noopener"
                      onClick={() => trackEvent("affiliate_outbound_click", { product_id: post.products[0]?.id, surface: "feed" })}
                      className="mt-3 inline-flex rounded-full bg-brand px-4 py-2 text-sm font-bold text-white hover:bg-brand-dark"
                    >
                      Shop on Amazon.ca
                    </a>
                  </div>
                )}

                <div className="mt-auto pt-6">
                  <div className="flex flex-wrap items-center gap-2 border-t border-rose-50 pt-4">
                    <button
                      type="button"
                      onClick={() => void action(post, "like", !post.liked)}
                      aria-pressed={post.liked}
                      className={`inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold ${post.liked ? "bg-rose-50 text-brand" : "text-slate-600 hover:bg-rose-50"}`}
                    >
                      <Heart
                        size={18}
                        fill={post.liked ? "currentColor" : "none"}
                        aria-hidden="true"
                      />{" "}
                      {post.likeCount}
                    </button>
                    <Link
                      href={`/feed/${encodeURIComponent(post.slug)}#comments`}
                      className="inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold text-slate-600 hover:bg-rose-50"
                    >
                      <MessageCircle size={18} aria-hidden="true" />{" "}
                      {post.commentCount}
                    </Link>
                    <button
                      type="button"
                      onClick={() => void action(post, "save", !post.saved)}
                      aria-pressed={post.saved}
                      className={`inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold ${post.saved ? "bg-rose-50 text-brand" : "text-slate-600 hover:bg-rose-50"}`}
                    >
                      <Bookmark
                        size={18}
                        fill={post.saved ? "currentColor" : "none"}
                        aria-hidden="true"
                      />{" "}
                      {post.saved ? "Saved" : "Save"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void action(post, "follow", !post.followingCreator)
                      }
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
                        Read the guide
                      </Link>
                    )}
                    <Link
                      href="/"
                      className="rounded-full border border-rose-100 px-4 py-2 text-sm font-bold text-brand hover:bg-rose-50"
                    >
                      Get an estimate
                    </Link>
                    <Link
                      href="/visualizer"
                      className="rounded-full border border-rose-100 px-4 py-2 text-sm font-bold text-brand hover:bg-rose-50"
                    >
                      Try this style
                    </Link>
                    <Link
                      href="/create-lead"
                      className="rounded-full border border-rose-100 px-4 py-2 text-sm font-bold text-brand hover:bg-rose-50"
                    >
                      Post a project
                    </Link>
                  </div>
                </div>
              </div>
          </article>
        ))}
      </div>
      {hasMore && (
        <div className="py-8 text-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => cursor && void load(cursor)}
            className="rounded-full bg-brand px-6 py-3 font-bold text-white disabled:opacity-60"
          >
            {loadingMore ? "Loading…" : "Load more inspiration"}
          </button>
        </div>
      )}
    </div>
  );
}

function CategoryButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-10 rounded-full px-4 text-sm font-semibold transition-colors ${active ? "bg-brand text-white" : "border border-rose-100 bg-white text-slate-700 hover:bg-rose-50 hover:text-brand"}`}
    >
      {children}
    </button>
  );
}

function categoryLabel(value: string) {
  return (
    INSPIRATION_CATEGORIES.find((category) => category.id === value)?.label ||
    "Renovation inspiration"
  );
}
