"use client";

import { PhotoWithFallback } from "@/components/PhotoWithFallback";
import InspirationShareButton from "@/components/InspirationShareButton";
import InspirationPhotoViewer from "@/components/InspirationPhotoViewer";
import InspirationPhotoCarousel from "@/components/InspirationPhotoCarousel";
import MarketingAdCard, { useMarketingAd } from "@/components/marketing/MarketingAdCard";
import type { MarketingAdContext } from "@/lib/marketing/client";
import { trackEvent } from "@/components/GoogleAnalytics";
import { INSPIRATION_CATEGORIES } from "@/lib/inspiration/constants";
import { getInspirationPostImageHref } from "@/lib/inspiration/links";
import {
  hasAssistantEstimatorHandoff,
  saveAssistantEstimatorHandoff,
} from "@/lib/assistant-visualizer-handoff";
import { useAuth } from "@clerk/nextjs";
import { Bookmark, Heart, MessageCircle, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";

interface FeedPost {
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
    description: string;
  }[];
  likeCount: number;
  commentCount: number;
  comments: { id: string; body: string; authorName: string }[];
  liked: boolean;
  saved: boolean;
  followingCreator: boolean;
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
}: {
  creatorId?: string;
  compact?: boolean;
}) {
  const [category, setCategory] = useState("all");
  const [savedOnly, setSavedOnly] = useState(false);
  const [followingOnly, setFollowingOnly] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [collectionId, setCollectionId] = useState("");
  const [collections, setCollections] = useState<{ id: string; name: string; _count: { items: number } }[]>([]);
  const [collectionsAvailable, setCollectionsAvailable] = useState(false);
  const [collectionName, setCollectionName] = useState("");
  const [collectionBusy, setCollectionBusy] = useState(false);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reportingPostId, setReportingPostId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reportDetails, setReportDetails] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);
  const { isLoaded, isSignedIn, userId } = useAuth();
  const router = useRouter();
  const requestId = useRef(0);
  const collectionRequestId = useRef(0);
  const loadingRef = useRef(false);
  const restoreScrollY = useRef<number | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const adContext: MarketingAdContext = { placement: "inspiration_feed", specialty: category === "all" ? null : category };
  const promotion = useMarketingAd(adContext);

  const requireSignIn = () => {
    window.location.href = `/sign-in?redirect_url=${encodeURIComponent(window.location.pathname + window.location.search)}`;
  };

  const getThisLook = (post: FeedPost) => {
    if (!isLoaded) {
      setMessage("Your account is still loading. Please try again.");
      return;
    }
    if (!isSignedIn || !userId) {
      requireSignIn();
      return;
    }
    try {
      if (
        hasAssistantEstimatorHandoff(sessionStorage) &&
        !window.confirm(
          "Another description is waiting for the estimator. Replace it with this inspiration?",
        )
      )
        return;
      const description =
        `I'm interested in a renovation inspired by ${post.title}. ${post.caption}`.slice(
          0,
          1000,
        );
      saveAssistantEstimatorHandoff(sessionStorage, userId, description);
      router.push("/?assistantEstimator=1#estimator-tool");
    } catch (error) {
      console.error(
        "[INSPIRATION_ESTIMATOR] Unable to transfer inspiration",
        error,
      );
      setMessage(
        "Could not transfer this idea. Open the estimator and describe your project there.",
      );
    }
  };

  const load = useCallback(
    async (nextCursor?: string, replace = false) => {
      if (!replace && loadingRef.current) return;
      const id = ++requestId.current;
      loadingRef.current = true;
      replace ? setLoading(true) : setLoadingMore(true);
      setError("");
      try {
        const params = new URLSearchParams({ category });
        if (search) params.set("q", search);
        if (nextCursor) params.set("cursor", nextCursor);
        if (creatorId) params.set("creator", creatorId);
        if (savedOnly) params.set("saved", "1");
        if (savedOnly && collectionId) params.set("collection", collectionId);
        if (followingOnly) params.set("following", "1");
        const response = await fetch(`/api/inspiration/posts?${params}`, {
          cache: "no-store",
        });
        const data = await response.json();
        if (id !== requestId.current) return;
        if (response.status === 401 && (savedOnly || followingOnly)) {
          requireSignIn();
          return;
        }
        if (!response.ok)
          throw new Error(data.error || "The inspiration feed is unavailable.");
        if (!Array.isArray(data.posts))
          throw new Error("The inspiration feed returned an invalid response.");
        setPosts((current) =>
          replace ? data.posts : [...current, ...data.posts],
        );
        setCursor(typeof data.nextCursor === "string" ? data.nextCursor : null);
      } catch (cause) {
        if (id === requestId.current)
          setError(
            cause instanceof Error
              ? cause.message
              : "The inspiration feed is unavailable.",
          );
      } finally {
        if (id === requestId.current) {
          loadingRef.current = false;
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [category, creatorId, savedOnly, followingOnly, collectionId, search, userId],
  );

  useEffect(() => { setCollectionId(""); }, [userId]);

  useEffect(() => {
    if (compact || creatorId) return;
    const savedPosition = Number(sessionStorage.getItem("qx-inspiration-feed-scroll"));
    if (Number.isFinite(savedPosition) && savedPosition > 0) {
      restoreScrollY.current = savedPosition;
    }
    return () => {
      sessionStorage.setItem("qx-inspiration-feed-scroll", String(window.scrollY));
    };
  }, [compact, creatorId]);

  useEffect(() => {
    const openSaved = () => {
      setCategory("all");
      setFollowingOnly(false);
      setSavedOnly(true);
    };
    window.addEventListener("inspiration:open-saved", openSaved);
    return () => window.removeEventListener("inspiration:open-saved", openSaved);
  }, []);

  const loadCollections = useCallback(async () => {
    const request = ++collectionRequestId.current;
    const response = await fetch("/api/inspiration/collections", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load collections.");
    if (request === collectionRequestId.current) {
      setCollectionsAvailable(data.available === true);
      setCollections(Array.isArray(data.collections) ? data.collections : []);
    }
  }, []);

  useEffect(() => {
    setCollections([]);
    setCollectionsAvailable(false);
    collectionRequestId.current++;
    if (!savedOnly || !isSignedIn) return;
    void loadCollections().catch((cause: unknown) => {
      console.error("[INSPIRATION_COLLECTIONS] Unable to load collections", cause);
      setMessage("Unable to load your collections.");
    });
    return () => { collectionRequestId.current++; };
  }, [savedOnly, isSignedIn, userId, loadCollections]);

  const updateCollection = async (body: { action: "create" | "delete" | "add" | "remove"; collectionId?: string; name?: string; slug?: string }) => {
    setCollectionBusy(true);
    try {
      const response = await fetch("/api/inspiration/collections", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const data = await response.json();
      if (response.status === 401) { requireSignIn(); return; }
      if (!response.ok) throw new Error(data.error || "Unable to update collection.");
      if (body.action === "create") setCollectionName("");
      if (body.action === "delete") setCollectionId("");
      await loadCollections();
      if (body.action === "remove" && body.collectionId === collectionId) void load(undefined, true);
      setMessage(body.action === "add" ? "Saved to collection." : "Collection updated.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Unable to update collection.");
    } finally { setCollectionBusy(false); }
  };

  useEffect(() => {
    setPosts([]);
    setCursor(null);
    void load(undefined, true);
    return () => {
      requestId.current++;
    };
  }, [load]);

  useEffect(() => {
    if (compact || creatorId) return;
    if (loading || loadingMore || restoreScrollY.current === null) return;
    const target = restoreScrollY.current;
    if (
      cursor &&
      document.documentElement.scrollHeight < target + window.innerHeight
    ) {
      void load(cursor);
      return;
    }
    restoreScrollY.current = null;
    sessionStorage.removeItem("qx-inspiration-feed-scroll");
    requestAnimationFrame(() => window.scrollTo({ top: target, behavior: "auto" }));
  }, [compact, creatorId, cursor, load, loading, loadingMore, posts.length]);

  useEffect(() => {
    if (compact || creatorId) return;
    let start: { x: number; y: number } | null = null;
    let distance = 0;
    const root = document.documentElement;
    const previousOverscroll = root.style.overscrollBehaviorY;
    root.style.overscrollBehaviorY = "contain";
    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      start =
        window.scrollY <= 0 && event.touches.length === 1 && touch
          ? { x: touch.clientX, y: touch.clientY }
          : null;
      distance = 0;
    };
    const onMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (
        !start ||
        !touch ||
        event.touches.length !== 1 ||
        window.scrollY > 0
      ) {
        start = null;
        distance = 0;
        setPullDistance(0);
        return;
      }
      const deltaY = touch.clientY - start.y;
      if (Math.abs(touch.clientX - start.x) > Math.abs(deltaY)) {
        start = null;
        setPullDistance(0);
        return;
      }
      distance = Math.max(0, Math.min(deltaY, 110));
      setPullDistance(distance);
    };
    const onEnd = () => {
      if (start && distance >= 85 && !loading && !loadingMore)
        void load(undefined, true);
      start = null;
      distance = 0;
      setPullDistance(0);
    };
    const onCancel = () => {
      start = null;
      distance = 0;
      setPullDistance(0);
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    window.addEventListener("touchcancel", onCancel, { passive: true });
    return () => {
      root.style.overscrollBehaviorY = previousOverscroll;
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onCancel);
    };
  }, [compact, creatorId, load, loading, loadingMore]);

  useEffect(() => {
    if (
      !cursor ||
      loading ||
      loadingMore ||
      error ||
      !sentinel.current ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void load(cursor);
      },
      { rootMargin: "400px" },
    );
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [cursor, loading, loadingMore, error, load]);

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
      setPosts((current) =>
        current
          .filter(
            (item) =>
              !(
                savedOnly &&
                name === "save" &&
                !active &&
                item.id === post.id
              ) &&
              !(
                followingOnly &&
                name === "follow" &&
                !active &&
                item.creator.id === post.creator.id
              ),
          )
          .map((item) => {
            if (name === "follow" && item.creator.id === post.creator.id)
              return { ...item, followingCreator: active };
            if (item.id !== post.id) return item;
            if (name === "like")
              return {
                ...item,
                liked: active,
                likeCount: Number(data.count) || 0,
              };
            if (name === "save") return { ...item, saved: active };
            return item;
          }),
      );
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
    <div className="mx-auto w-full max-w-[600px]">
      {pullDistance > 0 && (
        <p role="status" className="py-2 text-center text-xs text-slate-600">
          {pullDistance >= 85 ? "Release to refresh" : "Pull to refresh"}
        </p>
      )}
      {!creatorId && !compact && (
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            setCategory("all");
            setSavedOnly(false);
            setFollowingOnly(false);
            setSearch(searchText.trim().slice(0, 80));
          }}
          className="mb-3 flex items-center gap-2 rounded-full border border-rose-100 bg-white px-4 py-1"
        >
          <Search size={18} className="shrink-0 text-slate-500" aria-hidden="true" />
          <input
            type="search"
            aria-label="Search inspiration posts"
            maxLength={80}
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Search rooms, styles and ideas"
            className="min-h-10 min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
          <button
            type="submit"
            className="min-h-10 px-2 text-sm font-bold text-brand"
          >
            Search
          </button>
        </form>
      )}
      {!creatorId && !compact && (
        <div className="sticky top-0 z-20 -mx-4 mb-4 overflow-x-auto border-b border-rose-100 bg-[#fffafc]/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
          <div
            className="flex min-w-max gap-2"
            role="group"
            aria-label="Filter inspiration posts"
          >
            <CategoryButton
              active={category === "all" && !savedOnly && !followingOnly}
              onClick={() => {
                setSavedOnly(false);
                setFollowingOnly(false);
                setCategory("all");
              }}
            >
              For you
            </CategoryButton>
            <CategoryButton
              active={followingOnly}
              onClick={() => {
                setSavedOnly(false);
                setCategory("all");
                setFollowingOnly(true);
              }}
            >
              Following
            </CategoryButton>
            <CategoryButton
              active={savedOnly}
              onClick={() => {
                setCategory("all");
                setFollowingOnly(false);
                setSavedOnly(true);
              }}
            >
              Saved
            </CategoryButton>
            {INSPIRATION_CATEGORIES.map((item) => (
              <CategoryButton
                key={item.id}
                active={category === item.id && !savedOnly && !followingOnly}
                onClick={() => {
                  setSavedOnly(false);
                  setFollowingOnly(false);
                  setCategory(item.id);
                }}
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
      {savedOnly && collectionsAvailable && (
        <section className="mb-4 rounded-xl border border-rose-100 bg-white p-4" aria-label="Saved collections">
          <label className="block text-sm font-bold text-slate-800">
            Saved collections
            <select className="mt-1 w-full rounded-lg border border-rose-200 p-2" value={collectionId} onChange={(event) => setCollectionId(event.target.value)}>
              <option value="">All saved posts</option>
              {collections.map((item) => <option key={item.id} value={item.id}>{item.name} ({item._count.items})</option>)}
            </select>
          </label>
          <form className="mt-3 flex gap-2" onSubmit={(event) => { event.preventDefault(); void updateCollection({ action: "create", name: collectionName }); }}>
            <input aria-label="New collection name" className="min-w-0 flex-1 rounded-lg border border-rose-200 px-3 py-2 text-sm" maxLength={80} required value={collectionName} onChange={(event) => setCollectionName(event.target.value)} placeholder="New collection" />
            <button disabled={collectionBusy} className="rounded-full bg-brand px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Create</button>
          </form>
          {collectionId && <button type="button" disabled={collectionBusy} onClick={() => { if (window.confirm("Delete this collection? Your saved posts will remain saved.")) void updateCollection({ action: "delete", collectionId }); }} className="mt-3 text-sm font-semibold text-brand underline disabled:opacity-50">Delete collection</button>}
        </section>
      )}
      {loading && (
        <p role="status" className="py-12 text-center text-slate-600">
          Loading renovation inspiration…
        </p>
      )}
      {!loading && posts.length === 0 && !error && (
        <div className="rounded-2xl border border-rose-100 bg-white px-6 py-14 text-center">
          <Sparkles
            className="mx-auto mb-4 text-brand"
            size={32}
            aria-hidden="true"
          />
          <h2 className="text-xl font-bold text-slate-900">
            {savedOnly
              ? collectionId ? "No posts in this collection" : "No saved posts yet"
              : followingOnly
                ? "No posts from followed creators yet"
                : search
                  ? "No matching inspiration"
                  : "Your next idea starts here"}
          </h2>
          <p className="mt-2 text-slate-600">
            {savedOnly
              ? collectionId ? "Add ideas from all saved posts." : "Save ideas to find them here later."
              : followingOnly
                ? "Follow creators to see their approved posts here."
                : search
                  ? "Try another search or choose a different category."
                  : "Approved renovation inspiration will appear here. Share a finished project while the community grows."}
          </p>
          {!savedOnly && !followingOnly && (
            <Link
              href="/feed/submit"
              className="mt-5 inline-flex rounded-full bg-brand px-5 py-3 font-bold text-white"
            >
              Share a project
            </Link>
          )}
        </div>
      )}
      <div className="space-y-4 sm:space-y-6">
        {posts.map((post, index) => (
          <Fragment key={post.id}>
          <article
            className="-mx-4 overflow-hidden border-y border-rose-100 bg-white sm:mx-0 sm:rounded-xl sm:border sm:shadow-sm"
          >
            <header className="flex items-center gap-3 px-4 py-3">
              <Link
                href={post.creator.profileUrl}
                aria-label={`${post.creator.name}'s profile`}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#f7e7ed] text-sm font-bold text-brand"
              >
                {post.creator.name.trim().charAt(0).toUpperCase() || "Q"}
              </Link>
              <div className="min-w-0 flex-1">
                <Link
                  href={post.creator.profileUrl}
                  className="block truncate text-sm font-bold text-slate-900 hover:text-brand"
                >
                  {post.creator.name}{" "}
                  {post.creator.verified && (
                    <span
                      className="text-brand"
                      aria-label="Verified contractor"
                    >
                      ✓
                    </span>
                  )}
                </Link>
                <span className="text-xs text-slate-500">
                  {post.contentType === "sponsored"
                    ? "Sponsored"
                    : categoryLabel(post.category)}
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  void action(post, "follow", !post.followingCreator)
                }
                aria-pressed={post.followingCreator}
                className="min-h-11 px-2 text-sm font-bold text-brand hover:text-brand-dark"
              >
                {post.followingCreator ? "Following" : "Follow"}
              </button>
            </header>
            <InspirationPhotoCarousel images={post.images?.length ? post.images : [post.imageUrl]} alt={post.imageAlt} beforeAfter={post.comparisonAvailable === true}
              renderPhoto={(src, photoIndex) => <FeedPhoto post={{ ...post, imageUrl: src, imageAlt: photoIndex ? `${post.imageAlt}, photo ${photoIndex + 1}` : post.imageAlt }} onLike={() => { if (!post.liked) void action(post, "like", true); }} />}
            />
            <div className="px-3 pb-4 sm:px-4">
              {savedOnly && collectionsAvailable && collections.length > 0 && (
                <CollectionPostControls post={post} collections={collections} collectionId={collectionId} busy={collectionBusy} update={updateCollection} />
              )}
              <div className="flex items-center pt-1">
                <button
                  type="button"
                  onClick={() => void action(post, "like", !post.liked)}
                  aria-label={post.liked ? "Unlike post" : "Like post"}
                  aria-pressed={post.liked}
                  className={`flex h-11 w-11 items-center justify-center rounded-full hover:bg-rose-50 ${post.liked ? "text-brand" : "text-slate-800"}`}
                >
                  <Heart
                    size={24}
                    fill={post.liked ? "currentColor" : "none"}
                    aria-hidden="true"
                  />
                </button>
                <Link
                  href={`/feed/${encodeURIComponent(post.slug)}#comments`}
                  aria-label={`View ${post.commentCount} comments`}
                  className="flex h-11 w-11 items-center justify-center rounded-full text-slate-800 hover:bg-rose-50"
                >
                  <MessageCircle size={24} aria-hidden="true" />
                </Link>
                <InspirationShareButton
                  title={post.title}
                  description={post.caption}
                  imageUrl={post.imageUrl}
                  shareUrl={`/feed/${encodeURIComponent(post.slug)}`}
                  iconOnly
                />
                <button
                  type="button"
                  onClick={() => void action(post, "save", !post.saved)}
                  aria-label={post.saved ? "Remove saved post" : "Save post"}
                  aria-pressed={post.saved}
                  className={`ml-auto flex h-11 w-11 items-center justify-center rounded-full hover:bg-rose-50 ${post.saved ? "text-brand" : "text-slate-800"}`}
                >
                  <Bookmark
                    size={24}
                    fill={post.saved ? "currentColor" : "none"}
                    aria-hidden="true"
                  />
                </button>
              </div>
              <p className="px-1 text-sm font-bold text-slate-900">
                {post.likeCount} {post.likeCount === 1 ? "like" : "likes"}
              </p>
              <p className="mt-2 whitespace-pre-line px-1 text-sm leading-6 text-slate-800">
                <Link href={post.creator.profileUrl} className="mr-2 font-bold">
                  {post.creator.name}
                </Link>
                <Link
                  href={`/feed/${encodeURIComponent(post.slug)}`}
                  className="font-semibold"
                >
                  {post.title}
                </Link>{" "}
                {post.caption}
              </p>
              {post.comments.map((comment) => (
                <p
                  key={comment.id}
                  className="mt-1 px-1 text-sm leading-6 text-slate-700"
                >
                  <span className="mr-2 font-bold">{comment.authorName}</span>
                  {comment.body}
                </p>
              ))}
              <Link
                href={`/feed/${encodeURIComponent(post.slug)}#comments`}
                className="mt-2 block px-1 text-sm text-slate-500 hover:text-brand"
              >
                {post.commentCount
                  ? `View all ${post.commentCount} comments`
                  : "View comments"}
              </Link>
              <time
                dateTime={post.publishedAt}
                className="mt-2 block px-1 text-xs uppercase tracking-wide text-slate-500"
              >
                {formatDate(post.publishedAt)}
              </time>
              {post.products[0] && (
                <div className="mt-3 rounded-xl bg-[#fff8fb] p-3 text-sm">
                  <p className="font-bold text-brand">
                    Featured product · affiliate link
                  </p>
                  <p className="mt-1 font-semibold">{post.products[0].name}</p>
                  <p className="mt-1 text-slate-600">
                    {post.products[0].description}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    As an Amazon Associate I earn from qualifying purchases.
                  </p>
                  <a
                    href={post.products[0].trackingUrl}
                    target="_blank"
                    rel="sponsored nofollow noopener"
                    onClick={() =>
                      trackEvent("affiliate_outbound_click", {
                        product_id: post.products[0]?.id,
                        surface: "feed",
                      })
                    }
                    className="mt-2 inline-block font-bold text-brand"
                  >
                    Shop this look on Amazon.ca
                  </a>
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs font-semibold text-brand">
                <button
                  type="button"
                  onClick={() => getThisLook(post)}
                  className="py-2 hover:underline"
                >
                  Get an estimate for this look
                </button>
                <Link href="/create-lead" className="py-2 hover:underline">
                  Post a project
                </Link>
                <Link href="/visualizer" className="py-2 hover:underline">
                  Try this style
                </Link>
                {post.relatedBlogSlug && (
                  <Link
                    href={`/blog/${encodeURIComponent(post.relatedBlogSlug)}`}
                    className="py-2 hover:underline"
                  >
                    Read the guide
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMessage("");
                    setReportingPostId(
                      reportingPostId === post.id ? null : post.id,
                    );
                    setReportReason("");
                    setReportDetails("");
                  }}
                  aria-expanded={reportingPostId === post.id}
                  aria-controls={
                    reportingPostId === post.id
                      ? `report-form-${post.id}`
                      : undefined
                  }
                  disabled={submittingReport}
                  className="ml-auto py-2 text-slate-500 hover:text-brand"
                >
                  {reportingPostId === post.id ? "Cancel report" : "Report"}
                </button>
                <button
                  type="button"
                  onClick={() => void blockCreator(post)}
                  className="py-2 text-slate-500 hover:text-brand"
                >
                  Block
                </button>
              </div>
              {reportingPostId === post.id && (
                <form
                  id={`report-form-${post.id}`}
                  onSubmit={(event) => {
                    event.preventDefault();
                    void report(post);
                  }}
                  className="mt-3 rounded-xl border border-rose-100 bg-[#fff8fb] p-4"
                >
                  <h3 className="font-bold text-slate-900">Report this post</h3>
                  <label
                    htmlFor={`report-reason-${post.id}`}
                    className="mt-3 block text-sm font-semibold"
                  >
                    Reason
                  </label>
                  <select
                    id={`report-reason-${post.id}`}
                    required
                    value={reportReason}
                    onChange={(event) => setReportReason(event.target.value)}
                    className="mt-1 min-h-11 w-full rounded-xl border border-rose-200 bg-white px-3 text-sm"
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
                    className="mt-3 block text-sm font-semibold"
                  >
                    Additional details (optional)
                  </label>
                  <textarea
                    id={`report-details-${post.id}`}
                    value={reportDetails}
                    onChange={(event) => setReportDetails(event.target.value)}
                    maxLength={1000}
                    rows={3}
                    className="mt-1 w-full rounded-xl border border-rose-200 bg-white p-3 text-sm"
                  />
                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={submittingReport}
                      onClick={() => {
                        setReportingPostId(null);
                        setReportReason("");
                        setReportDetails("");
                      }}
                      className="min-h-11 rounded-full border border-rose-200 px-4 text-sm font-semibold"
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
            </div>
          </article>
          {!compact && !savedOnly && !creatorId && promotion && (index + 1) % promotion.frequency === 0 && index < posts.length - 1 &&
            <MarketingAdCard key={`${promotion.ad.id}-${index}`} ad={promotion.ad} context={adContext} />}
          </Fragment>
        ))}
      </div>
      {error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-rose-200 bg-white p-4 text-center"
        >
          <p className="text-sm font-semibold">{error}</p>
          <button
            type="button"
            onClick={() =>
              void load(
                posts.length && cursor ? cursor : undefined,
                !posts.length,
              )
            }
            className="mt-2 font-bold text-brand"
          >
            Try again
          </button>
        </div>
      )}
      {cursor && !error && (
        <div ref={sentinel} className="py-8 text-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void load(cursor)}
            className="rounded-full border border-rose-200 bg-white px-6 py-3 text-sm font-bold text-brand disabled:opacity-60"
          >
            {loadingMore ? "Loading…" : "Load more inspiration"}
          </button>
        </div>
      )}
    </div>
  );
}

function CollectionPostControls({ post, collections, collectionId, busy, update }: {
  post: FeedPost;
  collections: { id: string; name: string }[];
  collectionId: string;
  busy: boolean;
  update: (body: { action: "add" | "remove"; collectionId: string; slug: string }) => Promise<void>;
}) {
  const [target, setTarget] = useState("");
  return <div className="flex flex-wrap items-center gap-2 pt-3">
    <select aria-label={`Choose a collection for ${post.title}`} className="min-w-0 flex-1 rounded-lg border border-rose-200 p-2 text-sm" value={target} onChange={(event) => setTarget(event.target.value)}>
      <option value="">Choose collection</option>
      {collections.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
    <button type="button" disabled={!target || busy} onClick={() => void update({ action: "add", collectionId: target, slug: post.slug })} className="text-sm font-bold text-brand disabled:opacity-50">Add</button>
    {collectionId && <button type="button" disabled={busy} onClick={() => void update({ action: "remove", collectionId, slug: post.slug })} className="text-sm font-bold text-brand disabled:opacity-50">Remove from collection</button>}
  </div>;
}

function FeedPhoto({ post, onLike }: { post: FeedPost; onLike: () => void }) {
  const router = useRouter();
  const navigationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [heartVisible, setHeartVisible] = useState(false);
  const href = getInspirationPostImageHref(post);

  useEffect(
    () => () => {
      if (navigationTimer.current) clearTimeout(navigationTimer.current);
      if (heartTimer.current) clearTimeout(heartTimer.current);
    },
    [],
  );

  return (
    <div className="relative">
      <Link
        href={href}
        className="group relative block aspect-[4/5] touch-manipulation overflow-hidden bg-[#260611]"
        aria-label={`Open ${post.title}`}
        onClick={(event) => {
          if (
            event.detail === 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            event.button !== 0
          )
            return;
          event.preventDefault();
          if (navigationTimer.current) clearTimeout(navigationTimer.current);
          if (event.detail >= 2) {
            if (heartTimer.current) clearTimeout(heartTimer.current);
            setHeartVisible(true);
            heartTimer.current = setTimeout(() => setHeartVisible(false), 800);
            onLike();
          } else {
            navigationTimer.current = setTimeout(() => router.push(href), 350);
          }
        }}
      >
        <PhotoWithFallback
          src={post.imageUrl}
          alt={post.imageAlt}
          unoptimized
          sizes="(max-width: 600px) 100vw, 600px"
          sourceSet={`${post.imageUrl.replace("?variant=feed", "?variant=feed-small")} 1x, ${post.imageUrl} 2x`}
          className={post.beforeAfter ? "object-contain" : "object-cover"}
        />
        {heartVisible && (
          <Heart
            aria-hidden="true"
            fill="white"
            className="pointer-events-none absolute left-1/2 top-1/2 h-20 w-20 -translate-x-1/2 -translate-y-1/2 text-white drop-shadow-lg motion-safe:animate-pulse"
          />
        )}
        {(post.aiGenerated || post.beforeAfter) && (
          <span className="absolute left-3 top-3 rounded-full bg-[#260611]/85 px-3 py-1.5 text-xs font-bold text-white">
            {post.aiGenerated ? "AI-generated concept" : "Before & after"}
          </span>
        )}
        {post.aiGenerated && post.beforeAfter && (
          <span className="absolute bottom-3 left-3 rounded-full bg-[#260611]/85 px-3 py-1.5 text-xs font-bold text-white">
            Before &amp; after
          </span>
        )}
      </Link>
      <InspirationPhotoViewer
        src={fullImageUrl(post.imageUrl)}
        alt={post.imageAlt}
      />
    </div>
  );
}

function fullImageUrl(value: string) {
  const [path, query] = value.split("?");
  const params = new URLSearchParams(query);
  params.delete("variant");
  const remaining = params.toString();
  return `${path}${remaining ? `?${remaining}` : ""}`;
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
      className={`min-h-10 rounded-full px-4 text-sm font-semibold ${active ? "bg-brand text-white" : "border border-rose-100 bg-white text-slate-700 hover:bg-rose-50"}`}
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

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-CA", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
}
