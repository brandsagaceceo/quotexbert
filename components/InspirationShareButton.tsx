"use client";

import { useState } from "react";
import { Share2 } from "lucide-react";

interface InspirationShareButtonProps {
  title: string;
  description: string;
  imageUrl: string;
  shareUrl?: string;
  imageSharingAllowed?: boolean;
  iconOnly?: boolean;
}

export default function InspirationShareButton({
  title,
  description,
  imageUrl,
  shareUrl,
  imageSharingAllowed = true,
  iconOnly = false,
}: InspirationShareButtonProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const share = async (
    target:
      | "native"
      | "copy"
      | "facebook"
      | "pinterest"
      | "whatsapp"
      | "x"
      | "instagram",
  ) => {
    const url = shareUrl
      ? new URL(shareUrl, window.location.origin).href
      : window.location.href.split("#")[0] || window.location.href;
    const text = `${title} — ${description}`;
    if (target === "native" && navigator.share) {
      try {
        await navigator.share({ title, text, url });
      } catch (error) {
        if (error instanceof Error && error.name !== "AbortError") {
          await copy(url);
        }
      }
      return;
    }
    if (
      target === "copy" ||
      target === "instagram" ||
      (target === "native" && !navigator.share)
    ) {
      await copy(url);
      return;
    }

    const encodedUrl = encodeURIComponent(url);
    const encodedText = encodeURIComponent(title);
    const targets = {
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
      pinterest: `https://www.pinterest.com/pin/create/button/?url=${encodedUrl}&media=${encodeURIComponent(new URL(imageUrl, window.location.origin).href)}&description=${encodedText}`,
      whatsapp: `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`,
      x: `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedText}`,
    };
    const href =
      target === "pinterest" && !imageSharingAllowed
        ? targets.facebook
        : targets[target as keyof typeof targets];
    window.open(href, "_blank", "noopener,noreferrer,width=640,height=560");
    setOpen(false);
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setOpen(false);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this QuoteXbert link", url);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label="Share this QuoteXbert page"
        className={
          iconOnly
            ? "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-slate-800 hover:bg-rose-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
            : "inline-flex min-h-10 items-center gap-2 rounded-full border border-rose-100 px-4 text-sm font-semibold text-brand hover:bg-rose-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        }
      >
        <Share2 size={iconOnly ? 23 : 16} aria-hidden="true" />
        {iconOnly ? (
          <span className="sr-only">{copied ? "Link copied" : "Share"}</span>
        ) : copied ? (
          "Link copied"
        ) : (
          "Share"
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-30 mt-2 grid min-w-48 gap-1 rounded-xl border border-rose-100 bg-white p-2 shadow-xl">
          {typeof navigator !== "undefined" && "share" in navigator && (
            <button
              type="button"
              onClick={() => share("native")}
              className="rounded-lg px-3 py-2 text-left text-sm hover:bg-rose-50"
            >
              Share from device
            </button>
          )}
          <button
            type="button"
            onClick={() => share("facebook")}
            className="rounded-lg px-3 py-2 text-left text-sm hover:bg-rose-50"
          >
            Facebook
          </button>
          {imageSharingAllowed && (
            <button
              type="button"
              onClick={() => share("pinterest")}
              className="rounded-lg px-3 py-2 text-left text-sm hover:bg-rose-50"
            >
              Pinterest
            </button>
          )}
          <button
            type="button"
            onClick={() => share("whatsapp")}
            className="rounded-lg px-3 py-2 text-left text-sm hover:bg-rose-50"
          >
            WhatsApp
          </button>
          <button
            type="button"
            onClick={() => share("x")}
            className="rounded-lg px-3 py-2 text-left text-sm hover:bg-rose-50"
          >
            X
          </button>
          <button
            type="button"
            onClick={() => share("instagram")}
            className="rounded-lg px-3 py-2 text-left text-sm hover:bg-rose-50"
          >
            Instagram: copy link
          </button>
          <button
            type="button"
            onClick={() => share("copy")}
            className="rounded-lg px-3 py-2 text-left text-sm hover:bg-rose-50"
          >
            Copy link
          </button>
        </div>
      )}
    </div>
  );
}
