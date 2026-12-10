"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface PendingTask {
  taskId: string;
  conversationId: string;
  jobTitle: string;
  maxCredits: number;
  expiresAt: string;
}

export default function PendingEstimateApprovals() {
  const [tasks, setTasks] = useState<PendingTask[] | null>(null);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/contractor/ai-task-approvals?summary=1", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (response.status === 503) {
          setUnavailable(data.error || "AI estimate approvals are not enabled.");
          return;
        }
        if (!response.ok) throw new Error(data.error || "Unable to load estimate approvals.");
        if (!Array.isArray(data.tasks)) throw new Error("The estimate approval response is invalid.");
        setTasks(data.tasks);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : "Unable to load estimate approvals.");
      });
    return () => controller.abort();
  }, []);

  return (
    <section className="mb-6 rounded-xl border border-indigo-100 bg-white p-4 shadow-sm sm:p-5">
      <h2 className="text-lg font-bold text-slate-900">Private estimate approvals</h2>
      <p className="mt-1 text-sm text-slate-600">
        Review pending requests in their conversations. Opening a request does not generate an estimate or charge credits.
      </p>
      {!tasks && !error && !unavailable && <p role="status" className="mt-2 text-sm text-slate-600">Loading estimate approvals...</p>}
      {unavailable && <p role="status" className="mt-2 text-sm text-slate-600">{unavailable}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {tasks && tasks.length === 0 && <p className="mt-2 text-sm text-slate-600">No unexpired requests for active conversations.</p>}
      {tasks && tasks.length > 0 && (
        <ul className="mt-3 space-y-3 text-sm">
          {tasks.map((task) => {
            const expiry = typeof task.expiresAt === "string" && task.expiresAt ? new Date(task.expiresAt) : null;
            const time = expiry && Number.isFinite(expiry.getTime()) ? expiry.toISOString() : null;
            return (
              <li key={task.taskId} className="rounded-lg bg-slate-50 p-3">
                <Link href={`/conversations?conversationId=${encodeURIComponent(task.conversationId)}`} className="font-semibold text-indigo-700 underline">
                  {task.jobTitle}
                </Link>
                <p className="mt-1 text-slate-600">
                  Maximum {task.maxCredits.toLocaleString()} AI credits.{" "}
                  {time ? <>Expires <time dateTime={time}>{time.replace("T", " ").replace(/\.\d{3}Z$/, " UTC")}</time>.</> : "Expiry unavailable; open the conversation to review."}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-xs text-slate-500">Showing up to 10 requests; eligibility and costs are rechecked before approval.</p>
    </section>
  );
}
