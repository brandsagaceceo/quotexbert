"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import { INSPIRATION_CATEGORIES } from "@/lib/inspiration/constants";
import { optimizeBrowserPhoto } from "@/lib/browser-photo-optimization";
import {
  getInspirationImageValidationIssue,
  INSPIRATION_IMAGE_MIME_TYPES,
  INSPIRATION_IMAGE_VALIDATION_MESSAGES,
} from "@/lib/inspiration/image-validation";

interface PortfolioOption {
  id: string;
  title: string;
  projectType: string;
}

export default function SubmitInspirationPage() {
  const { isSignedIn, authUser, authLoading } = useAuth();
  const [portfolio, setPortfolio] = useState<PortfolioOption[]>([]);
  const [portfolioItemId, setPortfolioItemId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [extraFiles, setExtraFiles] = useState<File[]>([]);
  const [galleryEnabled, setGalleryEnabled] = useState(false);
  const [postType, setPostType] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const submissionLock = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/inspiration/features", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Unable to check photo options.");
        return response.json() as Promise<{ gallery: boolean }>;
      })
      .then((data) => { if (!controller.signal.aborted) setGalleryEnabled(data.gallery === true); })
      .catch((error: unknown) => { if (!controller.signal.aborted) { console.error("[INSPIRATION] Photo options unavailable", error); setMessage("Multiple-photo uploads are unavailable. You can still submit one photo."); } });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  useEffect(() => {
    if (!isSignedIn || authUser?.role !== "contractor") return;
    fetch("/api/inspiration/portfolio-options")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Portfolio is unavailable.");
        setPortfolio(Array.isArray(data.items) ? data.items : []);
      })
      .catch((error: unknown) =>
        setMessage(
          error instanceof Error ? error.message : "Portfolio is unavailable.",
        ),
      );
  }, [isSignedIn, authUser?.role]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submissionLock.current) return;
    submissionLock.current = true;
    setSubmitting(true);
    setMessage("");
    setNeedsSignIn(false);
    const formElement = event.currentTarget;
    try {
      if (!portfolioItemId) {
        if (!file) {
          setMessage("Choose one project photo before submitting.");
          return;
        }
        const imageIssue = getInspirationImageValidationIssue(file);
        if (imageIssue) {
          setMessage(INSPIRATION_IMAGE_VALIDATION_MESSAGES[imageIssue]);
          setFile(null);
          if (imageInputRef.current) imageInputRef.current.value = "";
          return;
        }
        if (galleryEnabled && postType === "before_after" && extraFiles.length === 0) {
          setMessage("Choose separate before and after photos, in that order.");
          return;
        }
      } else if (galleryEnabled && postType === "before_after") {
        setMessage("Upload separate before and after photos for a comparison.");
        return;
      }

      const data = new FormData(formElement);
      if (portfolioItemId) data.set("portfolioItemId", portfolioItemId);
      const maxUploadBytes = extraFiles.length ? 700 * 1024 : 4 * 1024 * 1024;
      if (file && !portfolioItemId) data.set("file", await optimizeBrowserPhoto(file, {
        width: 1600, height: 2200, maxUploadBytes,
      }));
      for (const extra of extraFiles) {
        data.append("additionalFiles", await optimizeBrowserPhoto(extra, { width: 1600, height: 2200, maxUploadBytes }));
      }
      data.set("ownershipConfirmed", String(data.has("ownershipConfirmed")));
      data.set(
        "publicationPermissionConfirmed",
        String(data.has("publicationPermissionConfirmed")),
      );
      data.set(
        "clientPermissionConfirmed",
        String(data.has("clientPermissionConfirmed")),
      );
      data.set("beforeAfter", String(data.has("beforeAfter")));
      data.set("genuineBeforeAfterConfirmed", String(data.has("genuineBeforeAfterConfirmed")));
      const response = await fetch("/api/inspiration/posts", {
        method: "POST",
        body: data,
      });
      const result = await response.json();
      if (response.status === 401) {
        setNeedsSignIn(true);
        setMessage(
          "Your sign-in session expired. Your project details and image are still on this page. Sign in in a new tab, then return here to submit.",
        );
        return;
      }
      if (!response.ok)
        throw new Error(result.error || "Your post could not be submitted.");
      formElement.reset();
      setFile(null);
      setExtraFiles([]);
      setPortfolioItemId("");
      setPostType("");
      setNeedsSignIn(false);
      setMessage(result.message || "Your post is awaiting review.");
    } catch (error) {
      setNeedsSignIn(false);
      setMessage(
        error instanceof Error
          ? error.message
          : "Your post could not be submitted.",
      );
    } finally {
      submissionLock.current = false;
      setSubmitting(false);
    }
  };

  if (authLoading)
    return (
      <main className="min-h-screen bg-[#fffafc] p-8 text-center">
        Checking your account…
      </main>
    );
  if (!isSignedIn) {
    return (
      <main className="min-h-screen bg-[#fffafc] px-4 py-16">
        <div className="mx-auto max-w-lg rounded-3xl bg-white p-8 text-center shadow-sm">
          <h1 className="text-3xl font-black text-[#260611]">
            Share a renovation project
          </h1>
          <p className="mt-3 text-slate-600">
            Sign in as a homeowner or contractor to submit an inspiration post.
          </p>
          <Link
            href="/sign-in?redirect_url=%2Ffeed%2Fsubmit"
            className="mt-5 inline-flex rounded-full bg-brand px-6 py-3 font-bold text-white"
          >
            Sign in
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#fffafc] px-4 py-10 sm:px-6">
      <form
        onSubmit={submit}
        className="mx-auto max-w-2xl rounded-3xl border border-rose-100 bg-white p-5 shadow-sm sm:p-8"
      >
        <Link
          href="/feed"
          className="text-sm font-bold text-brand hover:underline"
        >
          ← Back to feed
        </Link>
        <p className="mt-6 text-sm font-black uppercase tracking-[0.18em] text-brand">
          Community inspiration
        </p>
        <h1 className="mt-2 text-3xl font-black text-[#260611]">
          Share your project
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Only approved posts become public. Keep job photos and private
          homeowner details out of the feed. Images are stored privately and
          metadata is removed before review.
        </p>

        <div className="mt-6 grid gap-5">
          <Field label="Post title">
            <input
              name="title"
              required
              maxLength={120}
              className={inputClass}
              placeholder="A brighter kitchen refresh"
            />
          </Field>
          <Field label="Caption">
            <textarea
              name="caption"
              required
              maxLength={1800}
              rows={4}
              className={inputClass}
              placeholder="What changed? Share helpful design details. Do not include contact details, links or exact locations."
            />
          </Field>
          <Field label="Room or project category">
            <select
              name="category"
              required
              className={inputClass}
              defaultValue=""
            >
              <option value="" disabled>
                Select a category
              </option>
              {INSPIRATION_CATEGORIES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Describe the photos for accessibility">
            <input
              name="imageAlt"
              required
              maxLength={220}
              className={inputClass}
              placeholder="A white oak vanity with brass handles and a walk-in shower"
            />
            <span className="mt-1 block text-xs font-normal text-slate-500">
              For before-and-after posts, describe both stages.
            </span>
          </Field>
          <Field label="Post type">
            <select
              name="contentType"
              required
              className={inputClass}
              onChange={(event) => setPostType(event.target.value)}
              defaultValue={
                authUser?.role === "contractor" ? "contractor" : "homeowner"
              }
            >
              {(authUser?.role === "contractor"
                ? [
                    ["contractor", "Completed contractor project"],
                    ["before_after", "Before and after"],
                    ["tip", "Renovation tip"],
                  ]
                : [
                    ["homeowner", "Homeowner project"],
                    ["diy", "DIY project"],
                    ["before_after", "Before and after"],
                    ["tip", "Renovation tip"],
                  ]
              ).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <p className="text-xs leading-5 text-slate-500">
            {galleryEnabled ? "For a before-and-after comparison, choose separate photos of the same project: before first, after second." : "Before-and-after posts use one composite image with both stages visible."}
          </p>

          {authUser?.role === "contractor" && portfolio.length > 0 && (
            <Field label="Reuse an existing public portfolio photo (no re-upload needed)">
              <select
                value={portfolioItemId}
                onChange={(event) => {
                  const value = event.target.value;
                  setPortfolioItemId(value);
                  if (value) {
                    setFile(null);
                    setExtraFiles([]);
                    if (imageInputRef.current) imageInputRef.current.value = "";
                  }
                  setMessage("");
                }}
                className={inputClass}
              >
                <option value="">Upload a new completed-project photo</option>
                {portfolio.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title} — {item.projectType}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {!portfolioItemId && (
            <Field label={galleryEnabled ? "Project photos" : "One project photo"}>
              <input
                ref={imageInputRef}
                type="file"
                accept={INSPIRATION_IMAGE_MIME_TYPES.join(",")}
                multiple={galleryEnabled}
                required={!portfolioItemId}
                onChange={(event) => {
                  const selected = Array.from(event.currentTarget.files || []);
                  const selectedFile = selected[0] || null;
                  setNeedsSignIn(false);
                  if (!selectedFile) {
                    setFile(null);
                    setExtraFiles([]);
                    return;
                  }
                  if (selected.length > 5) {
                    setFile(null); setExtraFiles([]); event.currentTarget.value = "";
                    setMessage("Choose up to five photos.");
                    return;
                  }
                  const imageIssue = selected.map(getInspirationImageValidationIssue).find(Boolean);
                  if (imageIssue) {
                    setFile(null);
                    setExtraFiles([]);
                    event.currentTarget.value = "";
                    setMessage(
                      INSPIRATION_IMAGE_VALIDATION_MESSAGES[imageIssue],
                    );
                    return;
                  }
                  setFile(selectedFile);
                  setExtraFiles(selected.slice(1));
                  setMessage("");
                }}
                className={`${inputClass} file:mr-3 file:rounded-full file:border-0 file:bg-rose-50 file:px-3 file:py-2 file:font-bold file:text-brand`}
              />
              <span className="mt-1 block text-xs text-slate-500">
                JPEG, PNG or WebP, max 4 MB each. {galleryEnabled ? "Up to five photos, in the order selected." : "One vertical image per post."}
              </span>
              {file && previewUrl && (
                <div className="mt-3 rounded-2xl border border-rose-100 bg-[#fffafc] p-3">
                  <Image
                    src={previewUrl}
                    alt="Preview of your selected project photo"
                    width={800}
                    height={1000}
                    unoptimized
                    className="mx-auto max-h-80 w-full rounded-xl object-contain sm:max-h-96"
                  />
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <p className="min-w-0 break-all text-xs text-slate-600">
                      {file.name} · {(file.size / (1024 * 1024)).toFixed(1)} MB
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setFile(null);
                        setExtraFiles([]);
                        setMessage("");
                        if (imageInputRef.current)
                          imageInputRef.current.value = "";
                      }}
                      className="min-h-11 rounded-full border border-rose-200 px-4 py-2 text-sm font-bold text-brand hover:bg-rose-50"
                    >
                      Remove image
                    </button>
                  </div>
                  {extraFiles.length > 0 && <ol className="mt-2 list-inside list-decimal text-xs text-slate-600" start={2}>{extraFiles.map((item, index) => <li key={`${item.name}-${index}`}>{item.name}</li>)}</ol>}
                </div>
              )}
            </Field>
          )}

          {galleryEnabled && postType === "before_after" && <Consent name="genuineBeforeAfterConfirmed">
            The first two photos show the same renovation project before and after.
          </Consent>}
          <Consent name="ownershipConfirmed">
            I own these images or have the right to submit them.
          </Consent>
          <Consent name="publicationPermissionConfirmed">
            I give QuoteXbert permission to display these images publicly if the
            post is approved.
          </Consent>
          {authUser?.role === "contractor" && (
            <Consent name="clientPermissionConfirmed">
              The homeowner has authorized public use of this completed-project
              image.
            </Consent>
          )}

          {message && (
            <p
              role={needsSignIn ? "alert" : "status"}
              className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-brand"
            >
              {message}
              {needsSignIn && (
                <Link
                  href="/sign-in?redirect_url=%2Ffeed%2Fsubmit"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-1 font-bold underline"
                >
                  Sign in
                </Link>
              )}
            </p>
          )}
          <button
            type="submit"
            disabled={submitting}
            aria-busy={submitting}
            className="min-h-12 rounded-full bg-brand px-6 py-3 font-bold text-white hover:bg-brand-dark disabled:opacity-60"
          >
            {submitting ? "Submitting for review…" : "Submit for review"}
          </button>
        </div>
      </form>
    </main>
  );
}

const inputClass =
  "w-full rounded-xl border border-rose-100 bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-rose-100";

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block text-sm font-bold text-slate-800">
      {label}
      <span className="mt-2 block">{children}</span>
    </label>
  );
}

function Consent({
  name,
  children,
}: {
  name: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-start gap-3 text-sm leading-6 text-slate-700">
      <input
        type="checkbox"
        name={name}
        value="true"
        required
        className="mt-1 accent-brand"
      />
      <span>{children}</span>
    </label>
  );
}
