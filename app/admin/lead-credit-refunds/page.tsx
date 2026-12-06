"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import { useRouter } from "next/navigation";
import LoadingState from "@/components/ui/LoadingState";

const ADMIN_EMAILS = ["brandsagaceo@gmail.com", "quotexbert@gmail.com"];

interface RefundRequest {
  id: string;
  status: string;
  reason: string;
  evidence: string;
  reviewNote: string | null;
  createdAt: string;
  contractor: { id: string; name: string | null; email: string };
  leadCreditTransaction: {
    id: string;
    leadId: string | null;
    creditsDelta: number;
    source: string;
  } | null;
  universalCreditTransaction?: {
    id: string;
    leadId: string | null;
    creditsDelta: number;
    source: string;
    purpose: string;
  } | null;
}

function RefundReviewCard({
  request,
  onReviewed,
}: {
  request: RefundRequest;
  onReviewed: () => void;
}) {
  const [reviewNote, setReviewNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const transaction =
    request.leadCreditTransaction ?? request.universalCreditTransaction;

  const review = async (decision: "approve" | "reject") => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/lead-credit-refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: request.id, decision, reviewNote }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "Unable to update this request.");
        return;
      }
      onReviewed();
    } catch {
      setError("Unable to update this request. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-slate-900">
            {request.contractor.name || request.contractor.email}
          </h2>
          <p className="text-sm text-slate-600">{request.contractor.email}</p>
        </div>
        <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold capitalize text-amber-800">
          {request.status}
        </span>
      </div>
      <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-slate-500">Lead ID</dt>
          <dd className="break-all font-medium">
            {transaction?.leadId || "Unavailable"}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Credits</dt>
          <dd className="font-medium">
            {transaction ? Math.abs(transaction.creditsDelta) : 0} (
            {transaction?.source || "unknown"}
            {request.universalCreditTransaction ? " · universal lead allocation" : ""})
          </dd>
        </div>
      </dl>
      <div className="mt-4 space-y-3 text-sm">
        <p>
          <strong>Reason:</strong> {request.reason}
        </p>
        <p className="whitespace-pre-wrap">
          <strong>Evidence:</strong> {request.evidence}
        </p>
        <p className="text-xs text-slate-500">
          Submitted {new Date(request.createdAt).toLocaleString()}
        </p>
      </div>
      {request.status === "pending" && (
        <div className="mt-4 space-y-3">
          <label className="block text-sm font-medium text-slate-700">
            Review note (optional)
            <textarea
              maxLength={1000}
              value={reviewNote}
              onChange={(event) => setReviewNote(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 p-2"
              rows={2}
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => review("reject")}
              disabled={busy}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
            >
              Reject
            </button>
            <button
              type="button"
              onClick={() => review("approve")}
              disabled={busy}
              className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy ? "Saving..." : "Approve credit restoration"}
            </button>
          </div>
        </div>
      )}
      {request.reviewNote && (
        <p className="mt-4 text-sm text-slate-600">
          <strong>Review note:</strong> {request.reviewNote}
        </p>
      )}
    </article>
  );
}

export default function LeadCreditRefundReviewPage() {
  const { authUser, authLoading } = useAuth();
  const router = useRouter();
  const [requests, setRequests] = useState<RefundRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/lead-credit-refunds");
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "Unable to load refund requests.");
        return;
      }
      setRequests(data.requests || []);
    } catch {
      setError("Unable to load refund requests. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (
      !authUser ||
      !ADMIN_EMAILS.includes((authUser.email || "").toLowerCase())
    ) {
      router.replace("/");
      return;
    }
    void loadRequests();
  }, [authLoading, authUser, loadRequests, router]);

  if (authLoading || loading) {
    return (
      <LoadingState
        fullScreen
        title="Loading refund requests"
        subtitle="Checking access and requests"
      />
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-4xl">
        <h1 className="text-3xl font-bold text-slate-900">
          Lead Credit Refund Review
        </h1>
        <p className="mt-2 text-slate-600">
          Review evidence before approving or rejecting a credit restoration.
          Approvals are idempotent and tied to the original unlock.
        </p>
        {error && (
          <p
            role="alert"
            className="mt-5 rounded-lg bg-amber-50 p-4 text-sm text-amber-900"
          >
            {error}
          </p>
        )}
        {!error && requests.length === 0 && (
          <p className="mt-6 rounded-lg bg-white p-5 text-slate-600">
            No refund requests are waiting for review.
          </p>
        )}
        <div className="mt-6 space-y-4">
          {requests.map((request) => (
            <RefundReviewCard
              key={request.id}
              request={request}
              onReviewed={() => void loadRequests()}
            />
          ))}
        </div>
      </div>
    </main>
  );
}
