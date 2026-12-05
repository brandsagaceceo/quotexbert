"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import { INSPIRATION_CATEGORIES } from "@/lib/inspiration/constants";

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
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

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
    setMessage("");
    const formElement = event.currentTarget;
    const data = new FormData(formElement);
    if (portfolioItemId) data.set("portfolioItemId", portfolioItemId);
    if (file && !portfolioItemId) data.set("file", file);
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
    setSubmitting(true);
    try {
      const response = await fetch("/api/inspiration/posts", {
        method: "POST",
        body: data,
      });
      const result = await response.json();
      if (response.status === 401) {
        window.location.href = `/sign-in?redirect_url=${encodeURIComponent("/feed/submit")}`;
        return;
      }
      if (!response.ok)
        throw new Error(result.error || "Your post could not be submitted.");
      formElement.reset();
      setFile(null);
      setPortfolioItemId("");
      setMessage(result.message || "Your post is awaiting review.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Your post could not be submitted.",
      );
    } finally {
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
            className="mt-5 inline-flex rounded-full bg-[#800020] px-6 py-3 font-bold text-white"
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
          className="text-sm font-bold text-[#800020] hover:underline"
        >
          ← Back to feed
        </Link>
        <p className="mt-6 text-sm font-black uppercase tracking-[0.18em] text-[#800020]">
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
          <Field label="Describe the image for accessibility">
            <input
              name="imageAlt"
              required
              maxLength={220}
              className={inputClass}
              placeholder="A white oak vanity with brass handles and a walk-in shower"
            />
          </Field>
          <Field label="Post type">
            <select
              name="contentType"
              required
              className={inputClass}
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

          {authUser?.role === "contractor" && portfolio.length > 0 && (
            <Field label="Reuse an existing public portfolio photo (no re-upload needed)">
              <select
                value={portfolioItemId}
                onChange={(event) => setPortfolioItemId(event.target.value)}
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
            <Field label="One project photo">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                required={!portfolioItemId}
                onChange={(event) => setFile(event.target.files?.[0] || null)}
                className={`${inputClass} file:mr-3 file:rounded-full file:border-0 file:bg-rose-50 file:px-3 file:py-2 file:font-bold file:text-[#800020]`}
              />
              <span className="mt-1 block text-xs text-slate-500">
                JPEG, PNG or WebP, max 4 MB. One vertical image per post.
              </span>
            </Field>
          )}

          <Consent name="ownershipConfirmed">
            I own this image or have the right to submit it.
          </Consent>
          <Consent name="publicationPermissionConfirmed">
            I give QuoteXbert permission to display this image publicly if the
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
              role="status"
              className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-[#800020]"
            >
              {message}
            </p>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="min-h-12 rounded-full bg-[#800020] px-6 py-3 font-bold text-white hover:bg-[#6d001b] disabled:opacity-60"
          >
            {submitting ? "Submitting for review…" : "Submit for review"}
          </button>
        </div>
      </form>
    </main>
  );
}

const inputClass =
  "w-full rounded-xl border border-rose-100 bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:border-[#800020] focus:ring-2 focus:ring-rose-100";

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
        className="mt-1 accent-[#800020]"
      />
      <span>{children}</span>
    </label>
  );
}
