"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bell, Bookmark, Moon, Settings2, Shield, Sun, Users } from "lucide-react";

type FeedTheme = "light" | "dark" | "system";
const THEME_STORAGE_KEY = "qx-inspiration-feed-theme";

const THEME_OPTIONS: { value: FeedTheme; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light mode", icon: Sun },
  { value: "dark", label: "Dark mode", icon: Moon },
  { value: "system", label: "System theme", icon: Settings2 },
];

export default function FeedHeaderSettings() {
  const [theme, setTheme] = useState<FeedTheme>("system");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") {
      setTheme(stored);
    }
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const resolved = theme === "system" ? (media.matches ? "dark" : "light") : theme;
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

  const openSavedCollections = () => {
    setOpen(false);
    window.dispatchEvent(new Event("inspiration:open-saved"));
  };

  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Feed settings"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((current) => !current)}
        className="flex h-10 w-10 items-center justify-center rounded-full border border-brand/20 bg-white text-brand hover:bg-brand/5"
      >
        <Settings2 size={18} aria-hidden="true" />
      </button>
      {open && (
        <div
          aria-label="Feed settings"
          className="absolute right-0 top-full z-40 mt-2 w-60 rounded-2xl border border-rose-100 bg-white p-2 shadow-xl"
        >
          <p className="px-3 pb-1 pt-2 text-xs font-bold uppercase tracking-wide text-slate-500">
            Appearance
          </p>
          {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              role="menuitemradio"
              aria-checked={theme === value}
              onClick={() => chooseTheme(value)}
              className="flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-slate-800 hover:bg-rose-50"
            >
              <Icon size={16} aria-hidden="true" />
              <span className="flex-1">{label}</span>
              {theme === value && <span aria-hidden="true">✓</span>}
            </button>
          ))}
          <div className="my-2 border-t border-rose-100" />
          <button
            type="button"
            onClick={openSavedCollections}
            className="flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-slate-800 hover:bg-rose-50"
          >
            <Bookmark size={16} aria-hidden="true" />
            Saved collections
          </button>
          <Link
            href="/feed/blocked"
            onClick={() => setOpen(false)}
            className="flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium text-slate-800 hover:bg-rose-50"
          >
            <Users size={16} aria-hidden="true" />
            Blocked accounts
          </Link>
          <Link
            href="/profile"
            onClick={() => setOpen(false)}
            className="flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium text-slate-800 hover:bg-rose-50"
          >
            <Shield size={16} aria-hidden="true" />
            Privacy settings
          </Link>
          <Link
            href="/notifications/preferences"
            onClick={() => setOpen(false)}
            className="flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium text-slate-800 hover:bg-rose-50"
          >
            <Bell size={16} aria-hidden="true" />
            Notifications
          </Link>
          <Link
            href="/privacy"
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
