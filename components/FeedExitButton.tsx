"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import {
  FEED_EXIT_PATH_STORAGE_KEY,
  getInspirationFeedExitPath,
} from "@/lib/inspiration/feed-navigation";

export default function FeedExitButton() {
  const [href, setHref] = useState("/");

  useEffect(() => {
    try {
      setHref(
        getInspirationFeedExitPath(
          window.sessionStorage.getItem(FEED_EXIT_PATH_STORAGE_KEY),
        ),
      );
    } catch (error) {
      console.error("[FEED_NAV] Unable to read the previous page", error);
    }
  }, []);

  return (
    <Link
      href={href}
      aria-label="Exit the Inspiration Feed and return to the previous website section"
      className="inline-flex min-h-11 items-center gap-2 rounded-full border border-brand/20 bg-white px-3 text-sm font-bold text-brand transition-colors hover:bg-brand/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Back to QuoteXbert
    </Link>
  );
}
