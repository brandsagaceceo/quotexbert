"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/lib/hooks/useAuth";
import { startVisiblePolling } from "@/lib/visible-polling";
import {
  Home,
  Search,
  MessageCircle,
  Briefcase,
  User,
  Plus,
  Bell,
  Sparkles,
  FileEdit,
  X,
} from "lucide-react";

export default function MobileBottomNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { isSignedIn, authUser } = useAuth();
  const isFeedPage = pathname === "/feed" || pathname.startsWith("/feed/");
  const [showPostChoice, setShowPostChoice] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 48rem)");
    const updateViewport = () => setIsMobile(!desktop.matches);
    updateViewport();
    desktop.addEventListener("change", updateViewport);
    return () => desktop.removeEventListener("change", updateViewport);
  }, []);

  // Close the post-job choice sheet whenever navigation happens
  useEffect(() => {
    setShowPostChoice(false);
  }, [pathname]);

  useEffect(() => {
    if (!isMobile || isFeedPage || !isSignedIn || !authUser?.id) return;

    const fetchUnread = () => {
      fetch(`/api/notifications?userId=${authUser.id}`)
        .then((res) => res.json())
        .then((data) => {
          // Use server-computed unreadCount directly — avoids being limited by client-side take:100
          setUnreadCount(data.unreadCount ?? 0);
        })
        .catch(() => {});
    };

    if (document.visibilityState === "visible") fetchUnread();
    const stopPolling = startVisiblePolling(fetchUnread, 30000);

    // Clear badge immediately when the notifications page marks all as read
    const handleAllRead = () => setUnreadCount(0);
    window.addEventListener('notifications:allRead', handleAllRead);

    return () => {
      stopPolling();
      window.removeEventListener('notifications:allRead', handleAllRead);
    };
  }, [isFeedPage, isMobile, isSignedIn, authUser?.id]);

  useEffect(() => {
    if (!isMobile || isFeedPage || !isSignedIn || !authUser?.id) return;
    const fetchMessageUnread = () => {
      fetch(`/api/threads?userId=${authUser.id}`)
        .then((r) => r.json())
        .then((data) => {
          const total: number = (data.threads ?? []).reduce(
            (sum: number, t: { unreadCount?: number }) => sum + (t.unreadCount ?? 0),
            0
          );
          setUnreadMessageCount(total);
        })
        .catch(() => {});
    };
    if (document.visibilityState === "visible") fetchMessageUnread();
    const stopPolling = startVisiblePolling(fetchMessageUnread, 30000);
    // Refresh immediately when a thread is marked read so the badge clears without a 30s wait.
    const handleMessagesRead = () => {
      if (document.visibilityState === "visible") fetchMessageUnread();
    };
    window.addEventListener('messages:read', handleMessagesRead);
    return () => {
      stopPolling();
      window.removeEventListener('messages:read', handleMessagesRead);
    };
  }, [isFeedPage, isMobile, isSignedIn, authUser?.id]);

  if (!isSignedIn || !authUser) {
    return null;
  }

  if (isFeedPage) {
    const profileHref = "/profile";
    const feedItems = [
      { href: "/", label: "Home", icon: Home, active: false },
      { href: "/feed", label: "Feed", icon: Sparkles, active: pathname.startsWith("/feed") && pathname !== "/feed/submit" },
      { href: "/feed/submit", label: "Create Post", icon: Plus, active: pathname === "/feed/submit" },
      { href: "/messages", label: "Messages", icon: MessageCircle, active: pathname === "/messages" },
      { href: profileHref, label: "Profile", icon: User, active: pathname === profileHref },
    ];

    return (
      <nav
        aria-label="Feed navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 border-t border-gray-100 bg-white shadow-[0_-1px_6px_rgba(0,0,0,0.06)]"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)", "--bottom-nav-height": "44px" } as React.CSSProperties}
      >
        <div className="grid h-11 grid-cols-5">
          {feedItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={item.active ? "page" : undefined}
                className={`flex h-full flex-col items-center justify-center transition-colors ${
                  item.active ? "text-brand" : "text-gray-500 hover:text-brand"
                }`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                <span className="mt-0.5 text-[9px] font-medium leading-tight">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    );
  }

  if (authUser.role === "contractor") {
    const contractorItems = [
      { href: "/", label: "Home", icon: Home, active: pathname === "/" },
      { href: "/contractor/jobs", label: "Jobs", icon: Briefcase, active: pathname.startsWith("/contractor/jobs") },
      { href: "/notifications", label: "Alerts", icon: Bell, active: pathname === "/notifications", badge: unreadCount },
      { href: "/messages", label: "Messages", icon: MessageCircle, active: pathname === "/messages", badge: unreadMessageCount },
      { href: "/profile", label: "Profile", icon: User, active: pathname === "/profile" },
    ];
    return (
      <div
        className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-gray-100 z-50 shadow-[0_-1px_6px_rgba(0,0,0,0.06)]"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)", "--bottom-nav-height": "44px" } as React.CSSProperties}
      >
        <div className="grid grid-cols-5 h-11">
          {contractorItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative flex flex-col items-center justify-center h-full transition-colors ${
                  item.active ? "text-brand" : "text-gray-500 hover:text-brand"
                }`}
              >
                <span className="relative">
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  {"badge" in item && item.badge > 0 && (
                    <span className="absolute -top-1 -right-1.5 min-w-[14px] h-3.5 px-0.5 flex items-center justify-center bg-rose-600 text-white text-[9px] font-bold rounded-full leading-none">
                      {item.badge > 99 ? "99+" : item.badge}
                    </span>
                  )}
                </span>
                <span className="text-[9px] mt-0.5 font-medium leading-tight">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </div>
    );
  }

  // Homeowner: Home | Jobs | [Post Job center] | Messages | Profile
  const leftItems = [
    { href: "/", label: "Home", icon: Home, active: pathname === "/" },
    { href: "/notifications", label: "Alerts", icon: Bell, active: pathname === "/notifications", badge: unreadCount },
  ];
  const rightItems = [
    { href: "/messages", label: "Messages", icon: MessageCircle, active: pathname === "/messages", badge: unreadMessageCount },
    { href: "/profile", label: "Profile", icon: User, active: pathname === "/profile" },
  ];

  return (
    <div
      className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-gray-100 z-50 shadow-[0_-1px_6px_rgba(0,0,0,0.06)]"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)", "--bottom-nav-height": "44px" } as React.CSSProperties}
    >
      <div className="grid grid-cols-5 h-11 items-stretch">
        {/* Left two items */}
        {leftItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`relative flex flex-col items-center justify-center h-full transition-colors ${
                item.active ? "text-brand" : "text-gray-500 hover:text-brand"
              }`}
            >
              <span className="relative">
                <Icon className="h-[18px] w-[18px] shrink-0" />
                {"badge" in item && item.badge > 0 && (
                  <span className="absolute -top-1 -right-1.5 min-w-[14px] h-3.5 px-0.5 flex items-center justify-center bg-rose-600 text-white text-[9px] font-bold rounded-full leading-none">
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                )}
              </span>
              <span className="text-[9px] mt-0.5 font-medium leading-tight">{item.label}</span>
            </Link>
          );
        })}

        {/* Center Post Job button — opens a compact AI-first-vs-manual choice
            instead of jumping straight to the manual form (item 8). Reuses the
            existing estimator ("/") and manual form ("/create-lead") — no new
            pages are created. */}
        <button
          type="button"
          onClick={() => setShowPostChoice(true)}
          aria-label="Post a job"
          className={`flex flex-col items-center justify-center h-full transition-colors ${
            pathname === "/create-lead" ? "text-brand" : "text-gray-500 hover:text-brand"
          }`}
        >
          <Plus className="h-[18px] w-[18px] shrink-0" />
          <span className="text-[9px] mt-0.5 font-medium leading-tight">Post Job</span>
        </button>

        {/* Right two items */}
        {rightItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`relative flex flex-col items-center justify-center h-full transition-colors ${
                item.active ? "text-brand" : "text-gray-500 hover:text-brand"
              }`}
            >
              <span className="relative">
                <Icon className="h-[18px] w-[18px] shrink-0" />
                {"badge" in item && item.badge > 0 && (
                  <span className="absolute -top-1 -right-1.5 min-w-[14px] h-3.5 px-0.5 flex items-center justify-center bg-rose-600 text-white text-[9px] font-bold rounded-full leading-none">
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                )}
              </span>
              <span className="text-[9px] mt-0.5 font-medium leading-tight">{item.label}</span>
            </Link>
          );
        })}
      </div>

      {/* Post Job entry choice — compact bottom sheet, reuses existing pages only */}
      {showPostChoice && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm flex items-end justify-center"
          onClick={(e) => { if (e.target === e.currentTarget) setShowPostChoice(false); }}
        >
          <div
            className="w-full max-w-md bg-white rounded-t-2xl shadow-xl p-4 pb-5"
            style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 1.25rem)" }}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-slate-900">Post a Job</h3>
              <button
                type="button"
                onClick={() => setShowPostChoice(false)}
                aria-label="Close"
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Primary: AI Estimate First */}
            <button
              type="button"
              onClick={() => { setShowPostChoice(false); router.push("/"); }}
              className="w-full flex items-start gap-3 text-left bg-gradient-to-br from-rose-50 to-orange-50 border border-rose-200 rounded-xl p-3.5 mb-3 active:scale-[0.98] transition-transform"
            >
              <div className="flex-shrink-0 w-10 h-10 rounded-xl bg-brand flex items-center justify-center">
                <Sparkles className="h-5 w-5 text-white" />
              </div>
              <div>
                <p className="font-bold text-slate-900 text-sm">Get an AI Estimate First</p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Upload photos or describe your project and see an estimated cost before posting.
                </p>
              </div>
            </button>

            {/* Secondary: Manual Post */}
            <button
              type="button"
              onClick={() => { setShowPostChoice(false); router.push("/create-lead"); }}
              className="w-full flex items-center gap-3 text-left border border-slate-200 rounded-xl p-3.5 active:scale-[0.98] transition-transform hover:bg-slate-50"
            >
              <div className="flex-shrink-0 w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center">
                <FileEdit className="h-5 w-5 text-slate-600" />
              </div>
              <p className="font-semibold text-slate-700 text-sm">Post a Job Manually</p>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
