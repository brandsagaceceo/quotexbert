"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  FEED_EXIT_PATH_STORAGE_KEY,
  isInspirationFeedPath,
} from "@/lib/inspiration/feed-navigation";

export default function FeedHistoryTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname || isInspirationFeedPath(pathname)) return;

    try {
      window.sessionStorage.setItem(
        FEED_EXIT_PATH_STORAGE_KEY,
        `${pathname}${window.location.search}${window.location.hash}`,
      );
    } catch (error) {
      console.error("[FEED_NAV] Unable to remember the previous page", error);
    }
  }, [pathname]);

  return null;
}
