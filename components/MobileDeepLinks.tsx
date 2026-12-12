"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { mobileDeepLinkPath } from "@/lib/mobile-deep-link";

export default function MobileDeepLinks() {
  const router = useRouter();

  useEffect(() => {
    if (Capacitor.getPlatform() !== "ios") return;
    let active = true;
    let eventReceived = false;
    let remove: (() => Promise<void>) | undefined;
    const open = (url: string) => {
      const path = mobileDeepLinkPath(url);
      if (!active) return;
      if (!path) {
        console.warn("[MOBILE] Ignoring an unsupported deep link.");
        return;
      }
      router.push(path);
    };
    void (async () => {
      const listener = await App.addListener("appUrlOpen", ({ url }) => {
        eventReceived = true;
        open(url);
      });
      if (!active) {
        await listener.remove();
        return;
      }
      remove = () => listener.remove();
      const launch = await App.getLaunchUrl();
      if (launch && !eventReceived) open(launch.url);
    })().catch(() => {
      if (active) console.error("[MOBILE] Unable to initialize deep links.");
    });
    return () => {
      active = false;
      if (remove) void remove().catch(() => console.error("[MOBILE] Unable to remove deep-link listener."));
    };
  }, [router]);

  return null;
}
