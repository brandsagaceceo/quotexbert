"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Capacitor, type PermissionState } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";

export default function MobilePrivacyControls() {
  const [isIos, setIsIos] = useState(false);
  const [permission, setPermission] = useState<PermissionState | "loading" | "error">("loading");

  useEffect(() => {
    if (Capacitor.getPlatform() !== "ios") return;
    setIsIos(true);
    let active = true;
    let latest = 0;
    const refresh = () => {
      const request = ++latest;
      void PushNotifications.checkPermissions()
        .then((result) => { if (active && request === latest) setPermission(result.receive); })
        .catch(() => { if (active && request === latest) setPermission("error"); });
    };
    const onVisibilityChange = () => { if (document.visibilityState === "visible") refresh(); };
    refresh();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  if (!isIos) return null;
  const label = permission === "granted" ? "Allowed" :
    permission === "denied" ? "Denied" :
    permission === "loading" ? "Checking" :
    permission === "error" ? "Unavailable" : "Not requested";

  return (
    <section aria-label="iOS privacy and permissions" className="mx-3 my-3 rounded-xl border border-slate-200 bg-white p-4 text-sm">
      <h2 className="font-semibold text-slate-900">Privacy and device permissions</h2>
      <p className="mt-1 text-slate-700">Notification permission: {label}.</p>
      {permission === "error" && <p role="alert" className="text-red-700">Unable to check notification permission. Try again by reopening the app.</p>}
      <p className="mt-1 text-slate-600">Push delivery is not available yet. Manage camera, photos and notification permissions in iPhone Settings under QuoteXbert.</p>
      <div className="mt-2 flex flex-wrap gap-4">
        <Link href="/notifications" className="font-medium text-brand underline">Email and in-app notification settings</Link>
        <Link href="/privacy" className="font-medium text-brand underline">Privacy policy</Link>
      </div>
    </section>
  );
}
