"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import MarketingInquiryImages from "./MarketingInquiryImages";

type Inquiry = {
  id: string;
  companyName: string;
  status: string;
  createdAt: string;
  images: { id: string; kind: string; reviewStatus: string }[];
};
const input =
  "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900";
const field = "block text-sm font-semibold text-slate-700";

export default function MarketingInquiryForm({
  imagesEnabled,
  intakeEnabled,
}: {
  imagesEnabled: boolean;
  intakeEnabled: boolean;
}) {
  const { authUser, isSignedIn, authLoading } = useAuth();
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const requestKey = useRef<string | null>(null);

  useEffect(() => {
    setInquiries([]);
    if (!isSignedIn) {
      setInquiries([]);
      return;
    }
    let active = true;
    fetch("/api/marketing/inquiries", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok)
          throw new Error("Unable to load your inquiry history.");
        const data = (await response.json()) as { inquiries: Inquiry[] };
        if (active) setInquiries(data.inquiries);
      })
      .catch((reason: unknown) => {
        console.error("[MARKETING] Could not load inquiry history", reason);
        if (active) setError("Unable to load your inquiry history.");
      });
    return () => {
      active = false;
    };
  }, [isSignedIn, authUser?.id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const response = await fetch("/api/marketing/inquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestKey:
            requestKey.current ?? (requestKey.current = crypto.randomUUID()),
          companyName: values.get("companyName"),
          contactName: values.get("contactName"),
          contactEmail: values.get("contactEmail"),
          businessCategory: values.get("businessCategory"),
          serviceArea: values.get("serviceArea"),
          audience: values.get("audience"),
          placements: values.getAll("placements"),
          budget: values.get("budget"),
          details: values.get("details"),
          nonCompetingConfirmed: values.get("nonCompetingConfirmed") === "on",
        }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Unable to submit your inquiry.");
      setInquiries((current) => [
        {
          id: result.inquiry.id,
          companyName: String(values.get("companyName")),
          status: result.inquiry.status,
          createdAt: new Date().toISOString(),
          images: [],
        },
        ...current,
      ]);
      form.reset();
      requestKey.current = null;
      setSaved(true);
    } catch (reason) {
      console.error("[MARKETING] Inquiry submission failed", reason);
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to submit your inquiry.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (authLoading)
    return (
      <p className="mt-4 text-sm text-slate-600">Checking your account…</p>
    );
  if (!isSignedIn)
    return (
      <p className="mt-4 text-sm text-slate-700">
        <Link
          href="/sign-in?redirect_url=%2Fadvertise"
          className="font-bold text-brand underline"
        >
          Sign in
        </Link>{" "}
        {intakeEnabled
          ? "to submit and track an inquiry."
          : "to review your existing inquiries."}
      </p>
    );

  return (
    <div className="mt-6">
      {inquiries.length > 0 && (
        <section className="mb-6 rounded-xl bg-slate-50 p-4">
          <h3 className="font-bold text-slate-900">Your inquiries</h3>
          <ul className="mt-2 space-y-2 text-sm text-slate-700">
            {inquiries.map((item) => (
              <li key={item.id}>
                <p>
                  {item.companyName} — {item.status.replaceAll("_", " ")} ·{" "}
                  {new Date(item.createdAt).toLocaleDateString()}
                </p>
                {(imagesEnabled || item.images.length > 0) && (
                  <MarketingInquiryImages
                    inquiryId={item.id}
                    initialImages={item.images}
                    canUpload={
                      imagesEnabled &&
                      ["submitted", "reviewing", "contacted"].includes(
                        item.status,
                      )
                    }
                  />
                )}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">
            Campaign reporting is not available until campaigns and measurement
            are implemented.
          </p>
        </section>
      )}
      {intakeEnabled && (
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
          <label className={field}>
            Company name
            <input
              className={input}
              name="companyName"
              maxLength={120}
              required
            />
          </label>
          <label className={field}>
            Contact name
            <input
              className={input}
              name="contactName"
              maxLength={120}
              required
            />
          </label>
          <label className={field}>
            Contact email
            <input
              className={input}
              name="contactEmail"
              type="email"
              maxLength={254}
              required
            />
          </label>
          <label className={field}>
            Business category
            <select
              className={input}
              name="businessCategory"
              defaultValue=""
              required
            >
              <option value="" disabled>
                Choose a category
              </option>
              <option value="manufacturer">Manufacturer</option>
              <option value="supplier">Supplier</option>
              <option value="retailer">Retailer</option>
              <option value="equipment_rental">Equipment rental</option>
              <option value="workwear">Workwear</option>
              <option value="other_non_competing">
                Other non-competing business
              </option>
            </select>
          </label>
          <label className={field}>
            Service area
            <input
              className={input}
              name="serviceArea"
              maxLength={160}
              required
            />
          </label>
          <label className={field}>
            Preferred budget
            <input
              className={input}
              name="budget"
              maxLength={120}
              placeholder="Your proposed budget"
              required
            />
          </label>
          <label className={field}>
            Desired audience
            <select className={input} name="audience" defaultValue="" required>
              <option value="" disabled>
                Choose an audience
              </option>
              <option value="contractors">Contractors</option>
              <option value="homeowners">Homeowners</option>
              <option value="both">Both</option>
            </select>
          </label>
          <fieldset className="text-sm text-slate-700">
            <legend className="font-semibold">Desired placements</legend>
            {(
              [
                ["job_board", "Job Board"],
                ["inspiration_feed", "Inspiration Feed"],
                ["product_guide", "Product guide"],
                ["homepage", "Homepage"],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className="mr-3 mt-2 inline-flex items-center gap-1"
              >
                <input type="checkbox" name="placements" value={value} />{" "}
                {label}
              </label>
            ))}
          </fieldset>
          <label className={`${field} sm:col-span-2`}>
            Campaign interests and request
            <textarea
              className={input}
              name="details"
              maxLength={2000}
              rows={4}
              required
            />
          </label>
          <label className="flex items-start gap-2 text-sm text-slate-700 sm:col-span-2">
            <input
              className="mt-1"
              type="checkbox"
              name="nonCompetingConfirmed"
              required
            />{" "}
            I confirm this inquiry is for a business that does not compete for
            renovation contracting work.
          </label>
          {error && (
            <p role="alert" className="text-sm text-red-700 sm:col-span-2">
              {error}
            </p>
          )}
          {saved && (
            <p role="status" className="text-sm text-green-700 sm:col-span-2">
              Your inquiry was saved for manual review.
            </p>
          )}
          <button
            disabled={busy}
            className="min-h-11 rounded-full bg-brand px-5 py-3 font-bold text-white disabled:opacity-50 sm:col-span-2"
          >
            {busy ? "Submitting…" : "Submit inquiry"}
          </button>
        </form>
      )}
    </div>
  );
}
