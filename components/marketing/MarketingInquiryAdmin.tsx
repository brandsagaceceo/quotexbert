"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

type Activity = { id: string; note: string; createdAt: string };
type Inquiry = {
  id: string;
  companyName: string;
  contactName: string;
  contactEmail: string;
  businessCategory: string;
  serviceArea: string;
  audience: string;
  placements: string;
  budget: string;
  details: string;
  status: string;
  followUpAt: string | null;
  proposedPackage: string | null;
  updatedAt: string;
  activities: Activity[];
  images: {
    id: string;
    kind: string;
    reviewStatus: string;
    permissionConfirmedAt: string;
  }[];
};
const input = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2";

export default function MarketingInquiryAdmin() {
  const [items, setItems] = useState<Inquiry[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/admin/marketing/inquiries", {
        cache: "no-store",
      });
      if (!response.ok)
        throw new Error(
          response.status === 403
            ? "Administrator access is required."
            : "Unable to load inquiries.",
        );
      const data = (await response.json()) as { inquiries: Inquiry[] };
      setItems(data.inquiries);
    } catch (reason) {
      console.error("[MARKETING] Unable to load inquiries", reason);
      setError(
        reason instanceof Error ? reason.message : "Unable to load inquiries.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setSavingId(id);
    setError("");
    try {
      const response = await fetch("/api/admin/marketing/inquiries", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          status: data.get("status"),
          followUpAt: data.get("followUpAt"),
          proposedPackage: data.get("proposedPackage"),
          note: data.get("note"),
        }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Unable to save review.");
      form.reset();
      await load();
    } catch (reason) {
      console.error("[MARKETING] Unable to save review", reason);
      setError(
        reason instanceof Error ? reason.message : "Unable to save review.",
      );
    } finally {
      setSavingId(null);
    }
  }

  async function reviewImage(
    event: FormEvent<HTMLFormElement>,
    imageId: string,
  ) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSavingId(imageId);
    setError("");
    try {
      const response = await fetch(
        `/api/admin/marketing/images/${encodeURIComponent(imageId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision: data.get("decision"),
            note: data.get("note"),
            eligibilityVerified: data.get("eligibilityVerified") === "on",
          }),
        },
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Unable to review image.");
      await load();
    } catch (reason) {
      console.error("[MARKETING] Unable to review image", reason);
      setError(
        reason instanceof Error ? reason.message : "Unable to review image.",
      );
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="mt-6 space-y-4">
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">
          {error}
        </p>
      )}
      {loading && <p>Loading inquiries…</p>}
      {!loading && !error && items.length === 0 && (
        <p>No inquiries received.</p>
      )}
      {items.map((item) => (
        <article
          key={`${item.id}-${item.updatedAt}`}
          className="rounded-2xl border border-slate-200 bg-white p-5"
        >
          <h2 className="text-xl font-bold">{item.companyName}</h2>
          <p className="mt-2 text-sm text-slate-700">
            {item.contactName} · {item.contactEmail}
          </p>
          <p className="mt-2 text-sm text-slate-700">
            {item.businessCategory.replaceAll("_", " ")} · {item.serviceArea} ·
            Audience: {item.audience}
          </p>
          <p className="mt-2 text-sm text-slate-700">
            Requested placements: {item.placements} · Budget: {item.budget}
          </p>
          <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">
            {item.details}
          </p>
          {item.images.length > 0 && (
            <div className="mt-3 grid gap-3 text-sm">
              {item.images.map((image) => (
                <div key={image.id} className="rounded-xl bg-slate-50 p-3">
                  <a
                    className="font-semibold text-brand underline"
                    target="_blank"
                    rel="noopener"
                    href={`/api/marketing/inquiries/${encodeURIComponent(item.id)}/images/${encodeURIComponent(image.id)}`}
                  >
                    Review {image.kind} image
                  </a>
                  <p>
                    Status: {image.reviewStatus}. Permission confirmed{" "}
                    {new Date(image.permissionConfirmedAt).toLocaleDateString()}
                    .
                  </p>
                  {image.reviewStatus === "pending" &&
                    item.status === "reviewing" && (
                      <form
                        onSubmit={(event) => void reviewImage(event, image.id)}
                        className="mt-2 grid gap-2"
                      >
                        <label>
                          Decision
                          <select name="decision" className={input}>
                            <option value="rejected">Reject</option>
                            <option value="approved">
                              Approve for future campaign use
                            </option>
                          </select>
                        </label>
                        <label>
                          Review note
                          <input
                            name="note"
                            maxLength={1800}
                            className={input}
                            required
                          />
                        </label>
                        <label className="flex items-start gap-2">
                          <input type="checkbox" name="eligibilityVerified" /> I
                          verified business eligibility and image rights
                          (required for approval).
                        </label>
                        <button
                          disabled={savingId !== null}
                          className="rounded-full border border-brand px-3 py-2 font-semibold text-brand disabled:opacity-50"
                        >
                          Save creative decision
                        </button>
                      </form>
                    )}
                </div>
              ))}
            </div>
          )}
          <form
            onSubmit={(event) => void save(event, item.id)}
            className="mt-4 grid gap-3 sm:grid-cols-2"
          >
            <label className="text-sm font-semibold">
              Status
              <select
                name="status"
                defaultValue={item.status}
                className={input}
              >
                <option value="submitted">Submitted</option>
                <option value="reviewing">Reviewing</option>
                <option value="contacted">Contacted</option>
                <option value="declined">Declined</option>
                <option value="closed">Closed</option>
              </select>
            </label>
            <label className="text-sm font-semibold">
              Follow-up date
              <input
                name="followUpAt"
                type="date"
                defaultValue={item.followUpAt?.slice(0, 10) ?? ""}
                className={input}
              />
            </label>
            <label className="text-sm font-semibold sm:col-span-2">
              Proposed package
              <textarea
                name="proposedPackage"
                defaultValue={item.proposedPackage ?? ""}
                maxLength={2000}
                className={input}
                rows={2}
              />
            </label>
            <label className="text-sm font-semibold sm:col-span-2">
              Outreach or review note
              <textarea
                name="note"
                maxLength={2000}
                className={input}
                rows={2}
                required
              />
            </label>
            <button
              disabled={savingId !== null}
              className="rounded-full bg-brand px-5 py-3 text-sm font-bold text-white disabled:opacity-50 sm:col-span-2"
            >
              {savingId === item.id ? "Saving…" : "Save review"}
            </button>
          </form>
          {item.activities.length > 0 && (
            <div className="mt-4">
              <h3 className="text-sm font-bold">History</h3>
              <ul className="mt-2 space-y-2 text-sm text-slate-600">
                {item.activities.map((activity) => (
                  <li key={activity.id}>
                    <time>{new Date(activity.createdAt).toLocaleString()}</time>{" "}
                    — {activity.note}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}
