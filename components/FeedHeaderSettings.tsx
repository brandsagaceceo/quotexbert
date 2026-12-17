"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  Bell,
  Bookmark,
  Moon,
  Settings2,
  Shield,
  Sun,
  Users,
} from "lucide-react";
import { getFeedSettingsMenuLayout } from "@/lib/inspiration/feed-settings-menu-layout";

type FeedTheme = "light" | "dark" | "system";
type FeedMenuLayout = ReturnType<typeof getFeedSettingsMenuLayout>;
const THEME_STORAGE_KEY = "qx-inspiration-feed-theme";

const THEME_OPTIONS: { value: FeedTheme; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light mode", icon: Sun },
  { value: "dark", label: "Dark mode", icon: Moon },
  { value: "system", label: "System theme", icon: Settings2 },
];

export default function FeedHeaderSettings() {
  const [theme, setTheme] = useState<FeedTheme>("system");
  const [open, setOpen] = useState(false);
  const [menuLayout, setMenuLayout] = useState<FeedMenuLayout | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setMenuLayout(null);
      return;
    }

    const updateMenuLayout = () => {
      const trigger = triggerRef.current;
      const menu = menuRef.current;
      if (!trigger || !menu) return;

      const triggerRect = trigger.getBoundingClientRect();
      const bottomNav = document.querySelector<HTMLElement>(
        'nav[aria-label="Feed navigation"]',
      );
      const bottomBoundary = bottomNav?.getClientRects().length
        ? bottomNav.getBoundingClientRect().top
        : window.innerHeight;
      setMenuLayout(
        getFeedSettingsMenuLayout({
          triggerTop: triggerRect.top,
          triggerBottom: triggerRect.bottom,
          viewportHeight: window.innerHeight,
          bottomBoundary,
          menuHeight: menu.scrollHeight,
        }),
      );
    };

    updateMenuLayout();
    window.addEventListener("resize", updateMenuLayout);
    window.visualViewport?.addEventListener("resize", updateMenuLayout);
    return () => {
      window.removeEventListener("resize", updateMenuLayout);
      window.visualViewport?.removeEventListener("resize", updateMenuLayout);
    };
  }, [open]);

  useEffect(() => {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") {
      setTheme(stored);
    }
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const resolved =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
      document.documentElement.dataset.inspirationTheme = resolved;
    };

    applyTheme();
    if (theme === "system") media.addEventListener("change", applyTheme);
    return () => {
      if (theme === "system") media.removeEventListener("change", applyTheme);
      delete document.documentElement.dataset.inspirationTheme;
    };
  }, [theme]);

  const chooseTheme = (nextTheme: FeedTheme) => {
    window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    setTheme(nextTheme);
  };

  const openSavedPosts = () => {
    setOpen(false);
    window.dispatchEvent(new Event("inspiration:open-saved"));
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label="Feed settings"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls="feed-settings-menu"
        onClick={() => setOpen((current) => !current)}
        className="flex h-11 w-11 items-center justify-center rounded-full border border-brand/20 bg-white text-brand hover:bg-brand/5"
      >
        <Settings2 size={18} aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={menuRef}
          id="feed-settings-menu"
          role="menu"
          aria-label="Feed settings"
          className="absolute left-0 right-auto z-40 w-60 max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-rose-100 bg-white p-2 shadow-xl min-[26rem]:left-auto min-[26rem]:right-0"
          style={{
            top:
              menuLayout?.placement === "above"
                ? "auto"
                : "calc(100% + 0.5rem)",
            bottom:
              menuLayout?.placement === "above"
                ? "calc(100% + 0.5rem)"
                : "auto",
            maxHeight: menuLayout
              ? `${menuLayout.maxHeight}px`
              : "calc(100dvh - var(--bottom-nav-height, 44px) - env(safe-area-inset-bottom, 0px) - 9rem)",
            visibility: menuLayout ? "visible" : "hidden",
          }}
        >
          <p
            role="presentation"
            className="px-3 pb-1 pt-2 text-xs font-bold uppercase tracking-wide text-slate-500"
          >
            Appearance
          </p>
          {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              role="menuitemradio"
              aria-checked={theme === value}
              onClick={() => chooseTheme(value)}
              className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-slate-800 hover:bg-rose-50"
            >
              <Icon size={16} aria-hidden="true" />
              <span className="flex-1">{label}</span>
              {theme === value && <span aria-hidden="true">✓</span>}
            </button>
          ))}
          <div role="separator" className="my-2 border-t border-rose-100" />
          <button
            type="button"
            role="menuitem"
            onClick={openSavedPosts}
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-slate-800 hover:bg-rose-50"
          >
            <Bookmark size={16} aria-hidden="true" />
            Saved posts
          </button>
          <Link
            href="/feed/blocked"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-slate-800 hover:bg-rose-50"
          >
            <Users size={16} aria-hidden="true" />
            Blocked accounts
          </Link>
          <Link
            href="/profile"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-slate-800 hover:bg-rose-50"
          >
            <Shield size={16} aria-hidden="true" />
            Privacy settings
          </Link>
          <Link
            href="/notifications/preferences"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-slate-800 hover:bg-rose-50"
          >
            <Bell size={16} aria-hidden="true" />
            Notifications
          </Link>
          <Link
            href="/privacy"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="block rounded-xl px-3 py-2 text-xs text-slate-500 hover:bg-rose-50"
          >
            Privacy policy
          </Link>
        </div>
      )}
    </div>
  );
}
