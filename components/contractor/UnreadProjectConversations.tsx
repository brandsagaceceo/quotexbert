"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type UnreadConversation = {
  id: string;
  job: { title: string };
  unreadCount: number;
};

function isConversation(value: unknown): value is UnreadConversation {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  if (!item.job || typeof item.job !== "object") return false;
  const job = item.job as Record<string, unknown>;
  return typeof item.id === "string" && typeof job.title === "string" &&
    typeof item.unreadCount === "number" && Number.isSafeInteger(item.unreadCount) && item.unreadCount >= 0;
}

export default function UnreadProjectConversations({ userId }: { userId: string }) {
  const [conversations, setConversations] = useState<UnreadConversation[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setConversations(null);
    setError("");
    fetch(`/api/conversations?userId=${encodeURIComponent(userId)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Unable to load project conversations.");
        const data: unknown = await response.json();
        if (!Array.isArray(data) || !data.every(isConversation)) {
          throw new Error("The project conversation response is invalid.");
        }
        if (!controller.signal.aborted) {
          setConversations(data.filter((item) => item.unreadCount > 0).slice(0, 5));
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "Unable to load project conversations.");
        }
      });
    return () => controller.abort();
  }, [userId]);

  return (
    <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 className="text-lg font-bold text-slate-900">Unread project conversations</h2>
      <p className="mt-1 text-sm text-slate-600">
        Review unread messages in project conversations. Your separate Messages inbox remains available below.
      </p>
      {!conversations && !error && <p role="status" className="mt-2 text-sm text-slate-600">Loading project conversations...</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {conversations && conversations.length === 0 && <p className="mt-2 text-sm text-slate-600">No unread project conversations.</p>}
      {conversations && conversations.length > 0 && (
        <ul className="mt-3 space-y-2 text-sm">
          {conversations.map((conversation) => (
            <li key={conversation.id} className="rounded-lg bg-slate-50 p-3">
              <Link href={`/conversations?conversationId=${encodeURIComponent(conversation.id)}`} className="font-semibold text-rose-700 underline">
                {conversation.job.title}
              </Link>
              <span className="ml-2 text-slate-600">
                {conversation.unreadCount.toLocaleString()} unread {conversation.unreadCount === 1 ? "message" : "messages"}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Link href="/conversations" className="mt-3 inline-block text-sm font-semibold text-rose-700 underline">
        View all project conversations
      </Link>
      <p className="mt-1 text-xs text-slate-500">Showing up to five recent conversations with unread messages.</p>
    </section>
  );
}
