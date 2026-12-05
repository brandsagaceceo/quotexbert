"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/hooks/useAuth";

interface BlockedCreator {
  creatorId: string;
  name: string;
  createdAt: string;
}

export default function BlockedCreatorsPage() {
  const { isSignedIn, authLoading } = useAuth();
  const [blocks, setBlocks] = useState<BlockedCreator[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isSignedIn) return;
    fetch("/api/inspiration/blocks")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Unable to load blocked creators.");
        setBlocks(Array.isArray(data.blocks) ? data.blocks : []);
      })
      .catch((cause: unknown) =>
        setError(
          cause instanceof Error
            ? cause.message
            : "Unable to load blocked creators.",
        ),
      );
  }, [isSignedIn]);

  const unblock = async (creatorId: string) => {
    setError("");
    try {
      const response = await fetch("/api/inspiration/blocks", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ creatorId }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to unblock creator.");
      setBlocks((current) =>
        current.filter((item) => item.creatorId !== creatorId),
      );
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to unblock creator.",
      );
    }
  };

  if (authLoading)
    return (
      <main className="min-h-screen bg-[#fffafc] p-8 text-center">
        Checking your account…
      </main>
    );
  if (!isSignedIn)
    return (
      <main className="min-h-screen bg-[#fffafc] p-8 text-center">
        <p>Please sign in to manage blocked creators.</p>
        <Link
          className="mt-4 inline-block text-[#800020] underline"
          href="/sign-in?redirect_url=%2Ffeed%2Fblocked"
        >
          Sign in
        </Link>
      </main>
    );
  return (
    <main className="min-h-screen bg-[#fffafc] px-4 py-10">
      <div className="mx-auto max-w-2xl rounded-3xl border border-rose-100 bg-white p-6 shadow-sm sm:p-8">
        <Link
          href="/feed"
          className="text-sm font-bold text-[#800020] hover:underline"
        >
          ← Back to feed
        </Link>
        <h1 className="mt-5 text-3xl font-black text-[#260611]">
          Blocked creators
        </h1>
        {error && (
          <p
            role="alert"
            className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800"
          >
            {error}
          </p>
        )}
        <div className="mt-5 divide-y divide-rose-50">
          {blocks.map((block) => (
            <div
              key={block.creatorId}
              className="flex items-center justify-between gap-4 py-4"
            >
              <span className="font-semibold text-slate-800">{block.name}</span>
              <button
                type="button"
                onClick={() => void unblock(block.creatorId)}
                className="rounded-full border border-rose-200 px-4 py-2 text-sm font-bold text-[#800020] hover:bg-rose-50"
              >
                Unblock
              </button>
            </div>
          ))}
          {blocks.length === 0 && (
            <p className="py-5 text-sm text-slate-600">
              You haven’t blocked any creators.
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
