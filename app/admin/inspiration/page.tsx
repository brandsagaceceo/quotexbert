"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { INSPIRATION_CATEGORIES } from "@/lib/inspiration/constants";
import { optimizeBrowserPhoto } from "@/lib/browser-photo-optimization";
import { ContentOverview } from "@/components/admin/ContentOverview";
import AmazonReportReview from "@/components/admin/AmazonReportReview";

interface ProductRecord {
  id: string;
  productIdentifier: string;
  asin: string | null;
  name: string;
  category: string;
  destinationUrl: string;
  trackingUrl: string;
  description: string;
  relatedBlogSlug: string | null;
  verificationStatus: string;
  editorialStatus: string;
  active: boolean;
}

interface PostRecord {
  id: string;
  slug: string;
  title: string;
  caption: string;
  category: string;
  contentType: string;
  imageAlt: string;
  imageRightsSource: string;
  aiGenerated: boolean;
  beforeAfter: boolean;
  status: string;
  relatedBlogSlug: string | null;
  scheduledFor: string | null;
  createdAt: string;
  previewUrl: string;
  additionalImages?: { id: string; position: number }[];
  creatorName: string;
  products: {
    productId: string;
    product: { name: string; editorialStatus: string; active: boolean };
  }[];
}

interface SeoOverviewArticle {
  id: string;
  title: string;
  status: string;
  scheduledFor: string | null;
  autoScheduleAuthorized: boolean | null;
}
interface SeoOverviewProposal {
  id: string;
  article: { title: string } | null;
}

interface ReviewQueue {
  enabled: boolean;
  posts: PostRecord[];
  reports: {
    id: string;
    reason: string;
    details: string | null;
    post: { id: string; slug: string; title: string; status: string };
  }[];
  products: ProductRecord[];
  bundles: {
    id: string;
    status: string;
    caption: string | null;
    articleUpdateDraft: string | null;
    imagePrompt: string | null;
    imageAlt: string | null;
    shareTitle: string | null;
    shareDescription: string | null;
    relatedBlogSlug: string | null;
    imageRightsSource: string | null;
    scheduledFor: string | null;
    publishedAt: string | null;
    failureType: string | null;
    product: {
      id: string;
      name: string;
      description: string;
      destinationUrl: string;
      trackingUrl: string;
      relatedBlogSlug: string | null;
      verificationStatus: string;
      editorialStatus: string;
      active: boolean;
    } | null;
    article: { id: string; slug: string; title: string; status: string } | null;
    post: { id: string; slug: string; title: string; status: string } | null;
  }[];
  comments: {
    id: string;
    body: string;
    status: string;
    post: { id: string; slug: string; title: string };
    author: { displayName: string | null; role: string | null };
  }[];
  postCounts: Record<string, number>;
}

const inputClass =
  "w-full rounded-xl border border-rose-100 bg-white px-3 py-2.5 text-sm outline-none focus:border-brand";

export default function InspirationAdminPage() {
  const [queue, setQueue] = useState<ReviewQueue | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [amazonTag, setAmazonTag] = useState("");
  const [inspirationDraftDays, setInspirationDraftDays] = useState(7);
  const [amazonSettingsError, setAmazonSettingsError] = useState("");
  const [amazonSettingsLoaded, setAmazonSettingsLoaded] = useState(false);
  const [seoArticles, setSeoArticles] = useState<SeoOverviewArticle[] | null>(
    null,
  );
  const [seoOverviewError, setSeoOverviewError] = useState("");
  const [seoProposals, setSeoProposals] = useState<
    SeoOverviewProposal[] | null
  >(null);
  const [seoProposalError, setSeoProposalError] = useState("");
  const [productChecks, setProductChecks] = useState<
    Record<
      string,
      {
        destinationVerified: boolean;
        associatesTagVerified: boolean;
        imageRightsReviewed: boolean;
      }
    >
  >({});
  const [postChecks, setPostChecks] = useState<
    Record<
      string,
      {
        contactDetailsReviewed: boolean;
        qrCodesReviewed: boolean;
        businessAdvertisementsReviewed: boolean;
        privateInformationReviewed: boolean;
        imageRightsReviewed: boolean;
      }
    >
  >({});

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/inspiration", {
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(
          data.error || "Unable to load the content review queue.",
        );
      setQueue(data as ReviewQueue);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to load the content review queue.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const loadProposalSummary = useCallback(async () => {
    try {
      const response = await fetch(
        "/api/admin/seo-articles/proposals?summary=1",
        { cache: "no-store" },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to load guide updates.");
      setSeoProposals(data.proposals);
      setSeoProposalError("");
    } catch (cause) {
      setSeoProposals(null);
      setSeoProposalError(
        cause instanceof Error
          ? cause.message
          : "Unable to load guide updates.",
      );
    }
  }, []);

  useEffect(() => {
    void loadProposalSummary();
  }, [loadProposalSummary]);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/seo-articles", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Unable to load SEO articles.");
        if (active) setSeoArticles(data.articles);
      })
      .catch((cause: unknown) => {
        if (active)
          setSeoOverviewError(
            cause instanceof Error
              ? cause.message
              : "Unable to load SEO articles.",
          );
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/inspiration/settings", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Unable to load Amazon settings.");
        if (active) {
          setAmazonTag(data.amazonCanadaTag);
          setInspirationDraftDays(data.inspirationDraftDays);
          setAmazonSettingsLoaded(true);
        }
      })
      .catch((cause: unknown) => {
        if (active)
          setAmazonSettingsError(
            cause instanceof Error
              ? cause.message
              : "Unable to load Amazon settings.",
          );
      });
    return () => {
      active = false;
    };
  }, []);

  const saveAmazonSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setAmazonSettingsError("");
    try {
      const response = await fetch("/api/admin/inspiration/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amazonCanadaTag: amazonTag,
          inspirationDraftDays,
        }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to save Amazon settings.");
      setAmazonTag(data.amazonCanadaTag);
      setInspirationDraftDays(data.inspirationDraftDays);
      setNotice(
        "Content preferences saved. Products still require approval; scheduling needs separate deployment gates and a cron.",
      );
    } catch (cause) {
      setAmazonSettingsError(
        cause instanceof Error
          ? cause.message
          : "Unable to save Amazon settings.",
      );
    } finally {
      setSaving(false);
    }
  };

  const submitProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setSaving(true);
    setError("");
    setNotice("");
    const form = new FormData(formElement);
    const body = Object.fromEntries(form.entries());
    try {
      const response = await fetch("/api/admin/inspiration/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to save product.");
      setNotice(data.message || "Product candidate saved.");
      formElement.reset();
      await loadQueue();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to save product.",
      );
    } finally {
      setSaving(false);
    }
  };

  const submitPost = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setSaving(true);
    setError("");
    setNotice("");
    const form = new FormData(formElement);
    try {
      const photo = form.get("file");
      if (photo instanceof File && photo.size > 0) {
        form.set(
          "file",
          await optimizeBrowserPhoto(photo, {
            width: 1600,
            height: 2200,
            maxUploadBytes: 4 * 1024 * 1024,
          }),
        );
      }
      const response = await fetch("/api/admin/inspiration/posts", {
        method: "POST",
        body: form,
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to save curated post.");
      setNotice(data.message || "Curated post saved.");
      formElement.reset();
      await loadQueue();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to save curated post.",
      );
    } finally {
      setSaving(false);
    }
  };

  const saveBundle = async (
    bundleId: string,
    body: Record<string, unknown>,
  ) => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/admin/inspiration/bundles/${encodeURIComponent(bundleId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to save the bundle.");
      setNotice(data.message || "Bundle saved.");
      await loadQueue();
      if (data.proposalId) await loadProposalSummary();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to save the bundle.",
      );
    } finally {
      setSaving(false);
    }
  };

  const postAction = async (
    post: PostRecord,
    action: "approve" | "reject" | "hide" | "restore",
  ) => {
    const current = postChecks[post.id] || emptyPostChecks();
    const body = {
      action,
      title: (
        document.querySelector<HTMLInputElement>(
          `[name="title-${CSS.escape(post.id)}"]`,
        )?.value || post.title
      ).trim(),
      caption: (
        document.querySelector<HTMLTextAreaElement>(
          `[name="caption-${CSS.escape(post.id)}"]`,
        )?.value || post.caption
      ).trim(),
      contentType:
        document.querySelector<HTMLSelectElement>(
          `[name="type-${CSS.escape(post.id)}"]`,
        )?.value || post.contentType,
      relatedBlogSlug:
        document
          .querySelector<HTMLInputElement>(
            `[name="blog-${CSS.escape(post.id)}"]`,
          )
          ?.value.trim() || "",
      note:
        document
          .querySelector<HTMLTextAreaElement>(
            `[name="note-${CSS.escape(post.id)}"]`,
          )
          ?.value.trim() || "",
      scheduledFor: (() => {
        const value = document.querySelector<HTMLInputElement>(
          `[name="schedule-${CSS.escape(post.id)}"]`,
        )?.value;
        return value ? new Date(value).toISOString() : "";
      })(),
      ...(["approve", "restore"].includes(action)
        ? {
            productIds: Array.from(
              document.querySelectorAll<HTMLInputElement>(
                `[name="products-${CSS.escape(post.id)}"]:checked`,
              ),
            ).map((input) => input.value),
          }
        : {}),
      imageReview: current,
      reviewedImageIds: Array.from(document.querySelectorAll<HTMLInputElement>(`input[name="review-image-${post.id}"]:checked`)).map((input) => input.value),
    };
    if (action === "reject" || action === "hide")
      delete (body as Partial<typeof body>).imageReview;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/admin/inspiration/posts/${encodeURIComponent(post.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to update post.");
      setNotice(
        `Post ${action === "approve" || action === "restore" ? (body.scheduledFor ? "scheduled" : "published") : action === "reject" ? "rejected" : "hidden"}.`,
      );
      await loadQueue();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to update post.",
      );
    } finally {
      setSaving(false);
    }
  };

  const productAction = async (
    product: ProductRecord,
    action: "approve" | "deactivate" | "reject",
  ) => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/admin/inspiration/products/${encodeURIComponent(product.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            ...(productChecks[product.id] || {}),
          }),
        },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to update product.");
      setNotice(
        `Product ${action === "approve" ? "approved" : action === "reject" ? "rejected" : "deactivated"}.`,
      );
      await loadQueue();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to update product.",
      );
    } finally {
      setSaving(false);
    }
  };

  const reportAction = async (id: string, action: "resolve" | "dismiss") => {
    setSaving(true);
    setError("");
    try {
      const response = await fetch(
        `/api/admin/inspiration/reports/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to update report.");
      setNotice(`Report ${action === "resolve" ? "resolved" : "dismissed"}.`);
      await loadQueue();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to update report.",
      );
    } finally {
      setSaving(false);
    }
  };

  const commentAction = async (id: string, action: "hide" | "restore") => {
    setSaving(true);
    setError("");
    try {
      const response = await fetch(
        `/api/admin/inspiration/comments/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to moderate comment.");
      setNotice(`Comment ${action === "hide" ? "hidden" : "restored"}.`);
      await loadQueue();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to moderate comment.",
      );
    } finally {
      setSaving(false);
    }
  };

  const pendingPosts =
    queue?.posts.filter((post) => post.status === "pending") || [];
  const actionableProducts =
    queue?.products.filter(
      (product) => product.editorialStatus === "pending",
    ) || [];

  return (
    <main className="min-h-screen bg-[#fffafc] px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-black uppercase tracking-[0.18em] text-brand">
              QuoteXbert Blog Studio
            </p>
            <h1 className="mt-2 text-3xl font-black text-[#260611] sm:text-4xl">
              Inspiration & product review
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
              One queue for public posts, product candidates, reports and
              scheduled bundles. New content stays private until a human
              approves it. Curated automated drafts require separate deployment
              configuration and do not create or publish images.
            </p>
            <Link
              href="/admin/blog/seo"
              className="mt-2 inline-block text-sm font-semibold text-brand hover:underline"
            >
              Manage SEO articles and schedule
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/admin/blog/seo"
              className="rounded-full border border-rose-200 bg-white px-4 py-2.5 text-sm font-bold text-brand hover:bg-rose-50"
            >
              Open SEO Blog Studio
            </Link>
            <Link
              href="/feed"
              className="rounded-full bg-brand px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-dark"
            >
              View public feed
            </Link>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          >
            {notice}
          </p>
        )}
        {!loading && queue && !queue.enabled && (
          <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">
            The feed is disabled. Preview writes additionally require an
            isolated database and explicit feature flags.
          </p>
        )}
        {loading && (
          <p role="status" className="py-12 text-center text-slate-600">
            Loading review queue…
          </p>
        )}

        {queue && (
          <>
            <AmazonReportReview />
            <ContentOverview
              posts={queue.posts}
              articles={seoArticles}
              bundles={queue.bundles}
              products={queue.products}
              proposals={seoProposals}
              proposalError={seoProposalError}
              error={seoOverviewError}
            />
            <section className="mb-8 rounded-3xl border border-rose-100 bg-white p-5 shadow-sm sm:p-7">
              <h2 className="text-xl font-black text-[#260611]">
                Amazon Canada Associates
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Enter an ID from your approved Amazon.ca Associates account.
                Product links remain inactive until reviewed; verify that
                generated links comply with Amazon&apos;s current terms for this
                site.
              </p>
              {amazonSettingsError && (
                <p role="alert" className="mt-3 text-sm text-red-700">
                  {amazonSettingsError}
                </p>
              )}
              <form
                onSubmit={saveAmazonSettings}
                className="mt-4 flex flex-wrap items-end gap-3"
              >
                <label className="text-sm font-medium text-slate-700">
                  Canada tracking ID
                  <input
                    value={amazonTag}
                    onChange={(event) => setAmazonTag(event.target.value)}
                    disabled={!amazonSettingsLoaded}
                    maxLength={64}
                    className={`${inputClass} mt-1`}
                  />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Curated Feed drafts
                  <select
                    value={inspirationDraftDays}
                    disabled={!amazonSettingsLoaded}
                    onChange={(event) =>
                      setInspirationDraftDays(Number(event.target.value))
                    }
                    className={`${inputClass} mt-1`}
                  >
                    <option value={7}>Daily (existing behavior)</option>
                    <option value={3}>Monday, Wednesday, Friday</option>
                    <option value={4}>Monday, Tuesday, Thursday, Friday</option>
                    <option value={5}>Weekdays</option>
                  </select>
                </label>
                <button
                  disabled={saving || !amazonSettingsLoaded}
                  className="rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                >
                  Save content preferences
                </button>
              </form>
              <p className="mt-2 text-xs text-slate-600">
                Weekday drafts are eligible after 14:00 UTC. This preference
                does not enable generation, a scheduler, or publishing.
              </p>
            </section>
            <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["Posts awaiting review", queue.postCounts.pending || 0],
                ["Published posts", queue.postCounts.published || 0],
                ["Product candidates", actionableProducts.length],
                ["Reports to review", queue.reports.length],
              ].map(([label, count]) => (
                <div
                  key={label}
                  className="rounded-2xl border border-rose-100 bg-white p-4"
                >
                  <p className="text-xs font-semibold text-slate-500">
                    {label}
                  </p>
                  <p className="mt-1 text-2xl font-black text-brand">{count}</p>
                </div>
              ))}
            </div>

            <section className="mb-8 rounded-3xl border border-rose-100 bg-white p-5 shadow-sm sm:p-7">
              <h2 className="text-xl font-black text-[#260611]">
                Add a manual product candidate
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Only enter information verified from an approved Amazon.ca
                source. Prices, ratings and availability are not collected or
                shown.
              </p>
              <form
                onSubmit={submitProduct}
                className="mt-5 grid gap-4 sm:grid-cols-2"
              >
                <AdminField label="Internal product identifier">
                  <input
                    name="productIdentifier"
                    required
                    maxLength={100}
                    className={adminInput}
                    placeholder="manual-bathroom-shower-01"
                  />
                </AdminField>
                <AdminField label="ASIN (if verified)">
                  <input
                    name="asin"
                    maxLength={10}
                    className={adminInput}
                    placeholder="10-character ASIN"
                  />
                </AdminField>
                <AdminField label="Product name">
                  <input
                    name="name"
                    required
                    maxLength={180}
                    className={adminInput}
                  />
                </AdminField>
                <AdminField label="Category">
                  <input
                    name="category"
                    required
                    maxLength={80}
                    className={adminInput}
                    placeholder="bathroom-renovation"
                  />
                </AdminField>
                <AdminField label="Amazon.ca destination URL">
                  <input
                    name="destinationUrl"
                    type="url"
                    required
                    className={adminInput}
                    placeholder="Verified Amazon.ca product destination"
                  />
                </AdminField>
                <AdminField label="Approved Associates tracking URL">
                  <input
                    name="trackingUrl"
                    type="url"
                    className={adminInput}
                    placeholder="Exact approved Amazon.ca tagged link (optional if using configured ID)"
                  />
                </AdminField>
                <label className="flex items-start gap-2 text-sm text-slate-700 sm:col-span-2">
                  <input
                    type="checkbox"
                    name="useConfiguredTag"
                    className="mt-1"
                  />
                  If no manual link is provided, prepare a link using the
                  configured ID and a direct Amazon.ca product URL. Confirm its
                  eligibility and format before approval.
                </label>
                <AdminField label="Related published blog slug">
                  <input
                    name="relatedBlogSlug"
                    required
                    maxLength={100}
                    className={adminInput}
                    placeholder="rainfall-shower-renovation-guide"
                  />
                </AdminField>
                <AdminField label="Image rights/source record">
                  <input
                    name="imageRightsSource"
                    required
                    maxLength={250}
                    className={adminInput}
                    placeholder="Amazon Creators API / owned / licensed record"
                  />
                </AdminField>
                <div className="sm:col-span-2">
                  <AdminField label="Verified product description">
                    <textarea
                      name="description"
                      required
                      minLength={30}
                      maxLength={3000}
                      rows={3}
                      className={adminInput}
                      placeholder="Describe only verified product details; do not add unverified specs, prices, discounts or ratings."
                    />
                  </AdminField>
                </div>
                <button
                  disabled={saving}
                  className="rounded-full bg-brand px-5 py-3 text-sm font-bold text-white disabled:opacity-60 sm:col-span-2 sm:justify-self-start"
                >
                  {saving ? "Saving…" : "Save inactive candidate"}
                </button>
              </form>
            </section>

            <section className="mb-8 rounded-3xl border border-rose-100 bg-white p-5 shadow-sm sm:p-7">
              <h2 className="text-xl font-black text-[#260611]">
                Create a curated feed draft
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Use an owned, licensed or clearly labeled AI-generated cover.
                Amazon product images are not used as social covers.
              </p>
              <form
                onSubmit={submitPost}
                className="mt-5 grid gap-4 sm:grid-cols-2"
              >
                <AdminField label="AI bundle to turn into a reviewable feed post">
                  <select
                    name="bundleId"
                    className={adminInput}
                    onChange={(event) => {
                      const bundle = queue.bundles.find(
                        (item) => item.id === event.target.value,
                      );
                      if (!bundle) return;
                      const form = event.currentTarget.form;
                      if (!form) return;
                      const set = (name: string, value: string) => {
                        const input = form.elements.namedItem(name);
                        if (
                          input instanceof HTMLInputElement ||
                          input instanceof HTMLTextAreaElement ||
                          input instanceof HTMLSelectElement
                        )
                          input.value = value;
                      };
                      set("title", bundle.shareTitle || "");
                      set("caption", bundle.caption || "");
                      set("imageAlt", bundle.imageAlt || "");
                      set("relatedBlogSlug", bundle.relatedBlogSlug || "");
                      set("contentType", "featured_product");
                    }}
                  >
                    <option value="">No AI bundle</option>
                    {queue.bundles
                      .filter(
                        (bundle) =>
                          bundle.status === "pending_review" &&
                          bundle.product &&
                          bundle.relatedBlogSlug,
                      )
                      .map((bundle) => (
                        <option key={bundle.id} value={bundle.id}>
                          {bundle.product?.name} — {bundle.relatedBlogSlug}
                        </option>
                      ))}
                  </select>
                </AdminField>
                <AdminField label="Title">
                  <input
                    name="title"
                    required
                    maxLength={120}
                    className={adminInput}
                  />
                </AdminField>
                <AdminField label="Post type">
                  <select name="contentType" className={adminInput}>
                    <option value="tip">Renovation tip</option>
                    <option value="ai_concept">AI design concept</option>
                    <option value="featured_product">Featured product</option>
                    <option value="sponsored">Sponsored</option>
                    <option value="before_after">Before and after</option>
                  </select>
                </AdminField>
                <AdminField label="Category">
                  <select name="category" required className={adminInput}>
                    {INSPIRATION_CATEGORIES.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </AdminField>
                <AdminField label="Image source/rights">
                  <select
                    name="imageRightsSource"
                    required
                    defaultValue=""
                    className={adminInput}
                  >
                    <option value="" disabled>
                      Select the rights source for the uploaded image
                    </option>
                    <option value="owned">QuoteXbert-owned image</option>
                    <option value="licensed">Licensed image</option>
                    <option value="ai_generated">
                      AI-generated concept image
                    </option>
                  </select>
                </AdminField>
                <div className="sm:col-span-2">
                  <AdminField label="Caption">
                    <textarea
                      name="caption"
                      required
                      maxLength={1800}
                      rows={3}
                      className={adminInput}
                    />
                  </AdminField>
                </div>
                <AdminField label="Image description">
                  <input
                    name="imageAlt"
                    required
                    maxLength={220}
                    className={adminInput}
                  />
                </AdminField>
                <AdminField label="Related published blog slug (required for featured products)">
                  <input
                    name="relatedBlogSlug"
                    maxLength={100}
                    className={adminInput}
                  />
                </AdminField>
                <AdminField label="One original/rights-cleared image">
                  <input
                    type="file"
                    name="file"
                    required
                    accept="image/jpeg,image/png,image/webp"
                    className={adminInput}
                  />
                </AdminField>
                <p className="text-xs leading-5 text-slate-600 sm:col-span-2">
                  An AI image brief is not a finished image. Upload the actual
                  original or rights-cleared image and choose its verified
                  source above; do not use an Amazon product image as the
                  inspiration cover.
                </p>
                <AdminField label="Attach approved products">
                  <select
                    name="productIds"
                    multiple
                    className={`${adminInput} min-h-28`}
                  >
                    {queue.products
                      .filter(
                        (product) =>
                          product.active &&
                          product.editorialStatus === "approved" &&
                          product.verificationStatus === "verified",
                      )
                      .map((product) => (
                        <option key={product.id} value={product.id}>
                          {product.name}
                        </option>
                      ))}
                  </select>
                </AdminField>
                <button
                  disabled={saving}
                  className="rounded-full bg-brand px-5 py-3 text-sm font-bold text-white disabled:opacity-60 sm:col-span-2 sm:justify-self-start"
                >
                  {saving ? "Saving…" : "Save draft for review"}
                </button>
              </form>
            </section>

            <section className="mb-8">
              <h2 className="mb-4 text-2xl font-black text-[#260611]">
                Posts awaiting review ({pendingPosts.length})
              </h2>
              <div className="space-y-5">
                {pendingPosts.map((post) => (
                  <PostReviewCard
                    key={post.id}
                    post={post}
                    products={queue.products}
                    checks={postChecks[post.id] || emptyPostChecks()}
                    setChecks={(checks) =>
                      setPostChecks((current) => ({
                        ...current,
                        [post.id]: checks,
                      }))
                    }
                    saving={saving}
                    onAction={(action) => void postAction(post, action)}
                  />
                ))}
                {pendingPosts.length === 0 && (
                  <p className="rounded-2xl bg-white p-6 text-sm text-slate-600">
                    No posts are waiting for review.
                  </p>
                )}
              </div>
            </section>

            <section className="mb-8">
              <h2 className="mb-4 text-2xl font-black text-[#260611]">
                Published and hidden posts
              </h2>
              <div className="space-y-5">
                {queue.posts
                  .filter(
                    (post) =>
                      post.status === "published" ||
                      post.status === "scheduled" ||
                      post.status === "hidden",
                  )
                  .map((post) => (
                    <PostReviewCard
                      key={post.id}
                      post={post}
                      products={queue.products}
                      checks={postChecks[post.id] || emptyPostChecks()}
                      setChecks={(checks) =>
                        setPostChecks((current) => ({
                          ...current,
                          [post.id]: checks,
                        }))
                      }
                      saving={saving}
                      onAction={(action) => void postAction(post, action)}
                    />
                  ))}
                {queue.posts.every(
                  (post) =>
                    post.status !== "published" &&
                    post.status !== "scheduled" &&
                    post.status !== "hidden",
                ) && (
                  <p className="rounded-2xl bg-white p-6 text-sm text-slate-600">
                    No published, scheduled or hidden posts are in the queue.
                  </p>
                )}
              </div>
            </section>

            <section
              id="product-approval"
              className="mb-8 rounded-3xl border border-rose-100 bg-white p-5 shadow-sm sm:p-7"
            >
              <h2 className="text-xl font-black text-[#260611]">
                Product approval queue
              </h2>
              <div className="mt-4 space-y-4">
                {actionableProducts.map((product) => {
                  const checks = productChecks[product.id] || {
                    destinationVerified: false,
                    associatesTagVerified: false,
                    imageRightsReviewed: false,
                  };
                  return (
                    <div
                      key={product.id}
                      className="rounded-2xl border border-rose-100 p-4"
                    >
                      <h3 className="font-bold text-slate-900">
                        {product.name}
                      </h3>
                      <p className="mt-1 break-all text-xs text-slate-600">
                        ASIN: {product.asin || "not supplied"} ·{" "}
                        {product.category} · linked guide:{" "}
                        {product.relatedBlogSlug}
                      </p>
                      <p className="mt-2 break-all text-xs text-slate-500">
                        Destination:{" "}
                        <a
                          href={product.destinationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-brand underline"
                        >
                          verify Amazon.ca product
                        </a>{" "}
                        · Associates link:{" "}
                        <a
                          href={product.trackingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-brand underline"
                        >
                          verify exact tagged URL
                        </a>
                      </p>
                      <div className="mt-3 grid gap-2 text-sm text-slate-700 sm:grid-cols-3">
                        {(
                          [
                            "destinationVerified",
                            "associatesTagVerified",
                            "imageRightsReviewed",
                          ] as const
                        ).map((field) => (
                          <label key={field} className="flex gap-2">
                            <input
                              type="checkbox"
                              checked={checks[field]}
                              onChange={(event) =>
                                setProductChecks((current) => ({
                                  ...current,
                                  [product.id]: {
                                    ...checks,
                                    [field]: event.target.checked,
                                  },
                                }))
                              }
                              className="mt-1 accent-brand"
                            />
                            {field === "destinationVerified"
                              ? "Amazon.ca product identity/destination verified"
                              : field === "associatesTagVerified"
                                ? "Approved Associates tag confirmed"
                                : "Image/source rights reviewed"}
                          </label>
                        ))}
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          disabled={saving}
                          onClick={() => void productAction(product, "approve")}
                          className="rounded-full bg-brand px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
                        >
                          Approve product
                        </button>
                        <button
                          disabled={saving}
                          onClick={() => void productAction(product, "reject")}
                          className="rounded-full border border-rose-200 px-4 py-2 text-sm font-bold text-brand disabled:opacity-60"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  );
                })}
                {actionableProducts.length === 0 && (
                  <p className="text-sm text-slate-600">
                    No product candidates need approval.
                  </p>
                )}
                {queue.products
                  .filter((product) => product.active)
                  .map((product) => (
                    <div
                      key={product.id}
                      className="flex flex-wrap items-center justify-between gap-2 border-t border-rose-50 pt-3 text-sm"
                    >
                      <span>
                        {product.name} · active · guide:{" "}
                        {product.relatedBlogSlug}
                      </span>
                      <button
                        disabled={saving}
                        onClick={() =>
                          void productAction(product, "deactivate")
                        }
                        className="rounded-full border border-rose-200 px-3 py-1.5 font-semibold text-brand"
                      >
                        Deactivate
                      </button>
                    </div>
                  ))}
              </div>
            </section>

            <section className="mb-8 rounded-3xl border border-rose-100 bg-white p-5 shadow-sm sm:p-7">
              <h2 className="text-xl font-black text-[#260611]">
                Reported posts
              </h2>
              <div className="mt-4 space-y-3">
                {queue.reports.map((report) => (
                  <div key={report.id} className="rounded-xl bg-[#fffafc] p-4">
                    <Link
                      className="font-bold text-brand hover:underline"
                      href={`/feed/${encodeURIComponent(report.post.slug)}`}
                    >
                      {report.post.title}
                    </Link>
                    <p className="mt-1 text-sm text-slate-600">
                      {report.reason}
                      {report.details ? ` — ${report.details}` : ""}
                    </p>
                    <div className="mt-3 flex gap-2">
                      <button
                        disabled={saving}
                        onClick={() => void reportAction(report.id, "resolve")}
                        className="rounded-full bg-brand px-4 py-2 text-xs font-bold text-white"
                      >
                        Resolve
                      </button>
                      <button
                        disabled={saving}
                        onClick={() => void reportAction(report.id, "dismiss")}
                        className="rounded-full border border-rose-200 px-4 py-2 text-xs font-bold text-brand"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))}
                {queue.reports.length === 0 && (
                  <p className="text-sm text-slate-600">No open reports.</p>
                )}
              </div>
            </section>

            <section className="mb-8 rounded-3xl border border-rose-100 bg-white p-5 shadow-sm sm:p-7">
              <h2 className="text-xl font-black text-[#260611]">
                Recent comments
              </h2>
              <div className="mt-4 space-y-3">
                {queue.comments.map((comment) => (
                  <div key={comment.id} className="rounded-xl bg-[#fffafc] p-4">
                    <p className="text-sm text-slate-700">{comment.body}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      On: {comment.post.title} · {comment.status}
                    </p>
                    <button
                      disabled={saving}
                      onClick={() =>
                        void commentAction(
                          comment.id,
                          comment.status === "hidden" ? "restore" : "hide",
                        )
                      }
                      className="mt-2 rounded-full border border-rose-200 px-3 py-1.5 text-xs font-bold text-brand"
                    >
                      {comment.status === "hidden"
                        ? "Restore comment"
                        : "Hide comment"}
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <section
              id="content-bundles"
              className="rounded-3xl border border-rose-100 bg-white p-5 shadow-sm sm:p-7"
            >
              <h2 className="text-xl font-black text-[#260611]">
                Curated content bundles
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Curated drafts require configured gates and remain private until
                reviewed. Image generation is not enabled. Scheduled publishing
                only applies after a human approves a complete post.
              </p>
              <div className="mt-4 space-y-2">
                {queue.bundles.map((bundle) => (
                  <BundleReviewCard
                    key={bundle.id}
                    bundle={bundle}
                    saving={saving}
                    onSave={(body) => void saveBundle(bundle.id, body)}
                  />
                ))}
                {queue.bundles.length === 0 && (
                  <p className="text-sm text-slate-600">
                    No bundles have been generated. Daily generation remains
                    disabled until configured.
                  </p>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
}

function BundleReviewCard({
  bundle,
  saving,
  onSave,
}: {
  bundle: ReviewQueue["bundles"][number];
  saving: boolean;
  onSave: (body: Record<string, unknown>) => void;
}) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (
      bundle.article?.status === "published" &&
      String(form.get("articleUpdateDraft") || "").trim() &&
      !window.confirm(
        "Send this guide update to Blog Studio for review? It will not be published automatically.",
      )
    )
      return;
    const product = bundle.product
      ? {
          name: String(form.get("productName") || ""),
          description: String(form.get("productDescription") || ""),
          destinationUrl: String(form.get("destinationUrl") || ""),
          trackingUrl: String(form.get("trackingUrl") || ""),
        }
      : undefined;
    onSave({
      caption: String(form.get("caption") || ""),
      articleUpdateDraft: String(form.get("articleUpdateDraft") || ""),
      imagePrompt: String(form.get("imagePrompt") || ""),
      imageAlt: String(form.get("imageAlt") || ""),
      shareTitle: String(form.get("shareTitle") || ""),
      shareDescription: String(form.get("shareDescription") || ""),
      scheduledFor: String(form.get("scheduledFor") || ""),
      ...(product ? { product } : {}),
    });
  };

  return (
    <form
      onSubmit={submit}
      className="rounded-xl border border-rose-100 bg-[#fffafc] p-4 text-sm"
    >
      <p className="font-bold text-slate-900">
        {bundle.product?.name || "Product not selected"} · {bundle.status}
      </p>
      {bundle.product && (
        <>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold text-slate-600">
              Product name
              <input
                name="productName"
                required
                maxLength={180}
                defaultValue={bundle.product.name}
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="text-xs font-bold text-slate-600">
              Product description
              <textarea
                name="productDescription"
                required
                minLength={30}
                maxLength={3000}
                rows={2}
                defaultValue={bundle.product.description}
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="text-xs font-bold text-slate-600">
              Amazon.ca destination
              <input
                name="destinationUrl"
                type="url"
                required
                defaultValue={bundle.product.destinationUrl}
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="text-xs font-bold text-slate-600">
              Associates tracking URL
              <input
                name="trackingUrl"
                type="url"
                required
                defaultValue={bundle.product.trackingUrl}
                className={`${inputClass} mt-1`}
              />
            </label>
          </div>
          <p className="mt-2 text-xs text-amber-900">
            Current status: {bundle.product.editorialStatus}/
            {bundle.product.verificationStatus}
            {bundle.product.active ? " · active" : " · inactive"}. Any product
            or destination edit makes it inactive until reverified and approved.
          </p>
        </>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-bold text-slate-600">
          Feed caption
          <textarea
            name="caption"
            required
            maxLength={1800}
            rows={3}
            defaultValue={bundle.caption || ""}
            className={`${inputClass} mt-1`}
          />
        </label>
        <label className="text-xs font-bold text-slate-600">
          Proposed guide update
          <textarea
            name="articleUpdateDraft"
            maxLength={30000}
            rows={6}
            defaultValue={bundle.articleUpdateDraft || ""}
            className={`${inputClass} mt-1`}
          />
        </label>
        <label className="text-xs font-bold text-slate-600">
          Image concept brief (not an image)
          <textarea
            name="imagePrompt"
            maxLength={3000}
            rows={3}
            defaultValue={bundle.imagePrompt || ""}
            className={`${inputClass} mt-1`}
          />
        </label>
        <label className="text-xs font-bold text-slate-600">
          Image description
          <input
            name="imageAlt"
            maxLength={220}
            defaultValue={bundle.imageAlt || ""}
            className={`${inputClass} mt-1`}
          />
        </label>
        <label className="text-xs font-bold text-slate-600">
          Social title
          <input
            name="shareTitle"
            maxLength={120}
            defaultValue={bundle.shareTitle || ""}
            className={`${inputClass} mt-1`}
          />
        </label>
        <label className="text-xs font-bold text-slate-600">
          Social description
          <textarea
            name="shareDescription"
            maxLength={500}
            rows={2}
            defaultValue={bundle.shareDescription || ""}
            className={`${inputClass} mt-1`}
          />
        </label>
        <label className="text-xs font-bold text-slate-600">
          Preferred publication time (after approval)
          <input
            name="scheduledFor"
            type="datetime-local"
            defaultValue={toDateTimeLocal(bundle.scheduledFor)}
            className={`${inputClass} mt-1`}
          />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-600">
        {bundle.relatedBlogSlug && (
          <a
            href={`/blog/${encodeURIComponent(bundle.relatedBlogSlug)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-brand underline"
          >
            View linked guide
          </a>
        )}
        {bundle.article?.id && (
          <Link
            href="/admin/blog/seo"
            className="font-bold text-brand underline"
          >
            Open Blog Studio
          </Link>
        )}
        {!bundle.article && bundle.relatedBlogSlug && (
          <span>
            This guide is not a Blog Studio article; its update remains a
            private editorial task in this bundle.
          </span>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-600">
        A guide update is submitted as a pending Blog Studio proposal; it does
        not change a published article until a separate editor approves it. The
        image brief remains a task until an actual rights-cleared image is
        uploaded in the curated feed draft form.
      </p>
      {bundle.failureType && (
        <p className="mt-2 text-red-700">Issue: {bundle.failureType}</p>
      )}
      <button
        type="submit"
        disabled={saving || bundle.status !== "pending_review"}
        className="mt-4 rounded-full bg-brand px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
      >
        {saving ? "Saving…" : "Save editable bundle for approval"}
      </button>
    </form>
  );
}

function toDateTimeLocal(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function PostReviewCard({
  post,
  products,
  checks,
  setChecks,
  saving,
  onAction,
}: {
  post: PostRecord;
  products: ProductRecord[];
  checks: ReturnType<typeof emptyPostChecks>;
  setChecks: (checks: ReturnType<typeof emptyPostChecks>) => void;
  saving: boolean;
  onAction: (action: "approve" | "reject" | "hide" | "restore") => void;
}) {
  return (
    <article className="grid gap-5 rounded-3xl border border-rose-100 bg-white p-4 shadow-sm md:grid-cols-[minmax(240px,0.65fr)_minmax(0,1.35fr)] sm:p-6">
      <div>
      <div className="relative aspect-[4/5] overflow-hidden rounded-2xl bg-[#260611]">
        <img
          src={post.previewUrl}
          alt={post.imageAlt}
          className={
            post.beforeAfter
              ? "h-full w-full object-contain"
              : "h-full w-full object-cover"
          }
        />
      </div>
      {post.beforeAfter && post.additionalImages?.length ? <p className="mt-2 text-xs text-slate-600">Confirm that the first image is before and the second is after the same project.</p> : null}
      {post.additionalImages?.map((image) => <div key={image.id} className="mt-4">
        <img src={`${post.previewUrl}?image=${encodeURIComponent(image.id)}`} alt={`${post.imageAlt}, photo ${image.position + 1}`} className="aspect-[4/5] w-full rounded-2xl object-contain bg-[#260611]" />
        <label className="mt-2 flex gap-2 text-sm"><input type="checkbox" name={`review-image-${post.id}`} value={image.id} /> I reviewed this image for privacy, contact details, rights and advertising.</label>
      </div>)}
      </div>
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-wide text-brand">
          {post.status} · {post.creatorName} · {post.imageRightsSource}
          {post.beforeAfter ? " · Before & after" : ""}
        </p>
        <label className="mt-3 block text-xs font-bold text-slate-600">
          Title
          <input
            name={`title-${post.id}`}
            defaultValue={post.title}
            maxLength={120}
            className={`${adminInput} mt-1`}
          />
        </label>
        <label className="mt-3 block text-xs font-bold text-slate-600">
          Caption
          <textarea
            name={`caption-${post.id}`}
            defaultValue={post.caption}
            maxLength={1800}
            rows={3}
            className={`${adminInput} mt-1`}
          />
        </label>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold text-slate-600">
            Content type
            <select
              name={`type-${post.id}`}
              defaultValue={post.contentType}
              className={`${adminInput} mt-1`}
            >
              {[
                "homeowner",
                "contractor",
                "before_after",
                "ai_concept",
                "tip",
                "featured_product",
                "sponsored",
              ].map((item) => (
                <option key={item} value={item}>
                  {item.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-bold text-slate-600">
            Related published blog slug
            <input
              name={`blog-${post.id}`}
              defaultValue={post.relatedBlogSlug || ""}
              maxLength={100}
              className={`${adminInput} mt-1`}
            />
          </label>
        </div>
        <fieldset className="mt-4">
          <legend className="text-xs font-bold text-slate-600">
            Attach verified and approved products
          </legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {products
              .filter(
                (product) =>
                  product.active &&
                  product.editorialStatus === "approved" &&
                  product.verificationStatus === "verified",
              )
              .map((product) => (
                <label
                  key={product.id}
                  className="flex items-start gap-2 text-sm text-slate-700"
                >
                  <input
                    type="checkbox"
                    name={`products-${post.id}`}
                    value={product.id}
                    defaultChecked={post.products.some(
                      (item) => item.productId === product.id,
                    )}
                    className="mt-1 accent-brand"
                  />
                  {product.name}
                </label>
              ))}
          </div>
        </fieldset>
        <label className="mt-4 block text-xs font-bold text-slate-600">
          Internal moderation note (optional)
          <textarea
            name={`note-${post.id}`}
            maxLength={1000}
            rows={2}
            placeholder="Record the reason for this moderation decision."
            className={`${adminInput} mt-1`}
          />
          <span className="mt-1 block font-normal">
            Saved to the moderation record. Do not include personal information.
          </span>
        </label>
        <fieldset className="mt-4 rounded-2xl bg-amber-50 p-4">
          <legend className="px-1 text-xs font-bold text-amber-950">
            Required manual image review before approval
          </legend>
          <div className="grid gap-2 text-xs text-amber-950 sm:grid-cols-2">
            {(
              [
                "contactDetailsReviewed",
                "qrCodesReviewed",
                "businessAdvertisementsReviewed",
                "privateInformationReviewed",
                "imageRightsReviewed",
              ] as const
            ).map((field) => (
              <label key={field} className="flex gap-2">
                <input
                  type="checkbox"
                  checked={checks[field]}
                  onChange={(event) =>
                    setChecks({ ...checks, [field]: event.target.checked })
                  }
                  className="mt-0.5 accent-brand"
                />
                {field === "contactDetailsReviewed"
                  ? "No visible phone, email or contact solicitations"
                  : field === "qrCodesReviewed"
                    ? "No QR codes or scannable off-platform links"
                    : field === "businessAdvertisementsReviewed"
                      ? "No business advertisements"
                      : field === "privateInformationReviewed"
                        ? "No addresses, job details or private homeowner information"
                        : "Image ownership and publication rights verified"}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="mt-4 flex flex-wrap gap-2">
          {post.status === "pending" && (
            <>
              <label className="text-xs font-bold text-slate-600">
                Schedule publication (optional)
                <input
                  name={`schedule-${post.id}`}
                  type="datetime-local"
                  defaultValue={toDateTimeLocal(post.scheduledFor)}
                  className={`${adminInput} mt-1`}
                />
              </label>
              <p className="text-xs text-slate-500">
                Scheduled publishing requires separate configuration and
                approval. Until it is enabled and a scheduler is configured,
                approved posts remain scheduled rather than publishing
                automatically.
              </p>
              <button
                type="button"
                disabled={saving}
                onClick={() => onAction("approve")}
                className="rounded-full bg-brand px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
              >
                Approve / schedule
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => onAction("reject")}
                className="rounded-full border border-rose-200 px-4 py-2 text-sm font-bold text-brand disabled:opacity-60"
              >
                Reject
              </button>
            </>
          )}
          {(post.status === "published" || post.status === "scheduled") && (
            <button
              type="button"
              disabled={saving}
              onClick={() => onAction("hide")}
              className="rounded-full border border-rose-200 px-4 py-2 text-sm font-bold text-brand"
            >
              {post.status === "scheduled"
                ? "Cancel scheduled post"
                : "Unpublish"}
            </button>
          )}
          {post.status === "hidden" && (
            <button
              type="button"
              disabled={saving}
              onClick={() => onAction("restore")}
              className="rounded-full bg-brand px-4 py-2 text-sm font-bold text-white"
            >
              Restore after review
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function AdminField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block text-xs font-bold text-slate-700">
      {label}
      <span className="mt-1.5 block">{children}</span>
    </label>
  );
}

function emptyPostChecks() {
  return {
    contactDetailsReviewed: false,
    qrCodesReviewed: false,
    businessAdvertisementsReviewed: false,
    privateInformationReviewed: false,
    imageRightsReviewed: false,
  };
}

const adminInput =
  "w-full rounded-xl border border-rose-100 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-brand";
