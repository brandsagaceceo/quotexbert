"use client";

import React, { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  privatePhotoResponsiveSourceSet,
  privatePhotoThumbnailUrl,
} from "@/lib/private-photo-path";

interface JobPhotoGalleryProps {
  photos?: string[] | string | null | undefined;
  title?: string;
  className?: string;
  variant?: "grid" | "carousel";
}

function normalizePhotos(photos: JobPhotoGalleryProps["photos"]): string[] {
  const raw =
    typeof photos === "string"
      ? (() => {
          try {
            return JSON.parse(photos);
          } catch {
            return [];
          }
        })()
      : photos;

  return Array.isArray(raw)
    ? raw.filter(
        (photo): photo is string =>
          typeof photo === "string" && photo.trim().length > 0,
      )
    : [];
}

export default function JobPhotoGallery({
  photos,
  title = "Project photos",
  className = "",
  variant = "grid",
}: JobPhotoGalleryProps) {
  const photoUrls = normalizePhotos(photos);
  const [activePhoto, setActivePhoto] = useState<string | null>(null);
  const [failedPhotos, setFailedPhotos] = useState<Set<string>>(new Set());
  const [photoIndex, setPhotoIndex] = useState(0);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const visiblePhotos = photoUrls.filter((photo) => !failedPhotos.has(photo));
  const currentIndex = Math.min(photoIndex, visiblePhotos.length - 1);

  if (visiblePhotos.length === 0) {
    return (
      <div
        className={`rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-500 ${className}`}
      >
        No project photos uploaded.
      </div>
    );
  }

  const image = (photo: string, index: number, sizes: string) => (
    <img
      alt={`${title} ${index + 1}`}
      sizes={sizes}
      srcSet={privatePhotoResponsiveSourceSet(photo)}
      src={privatePhotoThumbnailUrl(photo)}
      className="h-full w-full object-cover transition-transform group-hover:scale-105"
      loading="lazy"
      decoding="async"
      onError={(event) => {
        if (event.currentTarget.getAttribute("src") !== photo) {
          event.currentTarget.removeAttribute("srcset");
          event.currentTarget.src = photo;
        } else {
          setFailedPhotos((prev) => new Set(prev).add(photo));
        }
      }}
    />
  );

  const preview = activePhoto && (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/80 p-4"
      onClick={() => setActivePhoto(null)}
    >
      <div className="relative max-h-[calc(100dvh-2rem)] max-w-5xl overflow-hidden rounded-2xl bg-black">
        <button
          type="button"
          onClick={() => setActivePhoto(null)}
          className="absolute right-3 top-3 z-10 rounded-full bg-white/90 p-2 text-slate-900 shadow-lg hover:bg-white"
          aria-label="Close photo preview"
        >
          <X className="h-5 w-5" />
        </button>
        <img
          src={activePhoto}
          alt={title}
          className="max-h-[calc(100dvh-2rem)] w-auto max-w-full object-contain"
          onClick={(event) => event.stopPropagation()}
        />
      </div>
    </div>
  );

  if (variant === "carousel") {
    const photo = visiblePhotos[currentIndex]!;
    return (
      <div
        className={className}
        data-job-photo-gallery
        onTouchStart={(event) => {
          suppressClick.current = false;
          const touch = event.touches[0];
          touchStart.current =
            event.touches.length === 1 && touch
              ? { x: touch.clientX, y: touch.clientY }
              : null;
        }}
        onTouchEnd={(event) => {
          const start = touchStart.current;
          const touch = event.changedTouches[0];
          touchStart.current = null;
          if (!start || !touch) return;
          const deltaX = touch.clientX - start.x;
          const deltaY = touch.clientY - start.y;
          if (Math.abs(deltaX) < 50 || Math.abs(deltaX) <= Math.abs(deltaY))
            return;
          suppressClick.current = true;
          setPhotoIndex(
            Math.max(
              0,
              Math.min(
                visiblePhotos.length - 1,
                currentIndex + (deltaX < 0 ? 1 : -1),
              ),
            ),
          );
        }}
        onTouchCancel={() => {
          touchStart.current = null;
        }}
      >
        <div className="relative aspect-[4/3] overflow-hidden bg-slate-100">
          <button
            type="button"
            className="h-full w-full"
            onClick={() => {
              if (suppressClick.current) {
                suppressClick.current = false;
                return;
              }
              setActivePhoto(photo);
            }}
            aria-label={`Open ${title.toLowerCase()} ${currentIndex + 1}`}
          >
            {image(photo, currentIndex, "(max-width: 640px) 100vw, 600px")}
          </button>
          {visiblePhotos.length > 1 && (
            <>
              <span className="absolute right-3 top-3 rounded-full bg-black/70 px-2 py-1 text-xs font-semibold text-white">
                {currentIndex + 1} / {visiblePhotos.length}
              </span>
              {currentIndex > 0 && (
                <button
                  type="button"
                  aria-label="Previous photo"
                  onClick={() => setPhotoIndex(currentIndex - 1)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-black/70 p-2 text-white"
                >
                  <ChevronLeft size={20} />
                </button>
              )}
              {currentIndex < visiblePhotos.length - 1 && (
                <button
                  type="button"
                  aria-label="Next photo"
                  onClick={() => setPhotoIndex(currentIndex + 1)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-black/70 p-2 text-white"
                >
                  <ChevronRight size={20} />
                </button>
              )}
              <div
                className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-2"
                aria-label="Photo pagination"
              >
                {visiblePhotos.map((item, index) => (
                  <button
                    key={`${item}-${index}`}
                    type="button"
                    aria-label={`Photo ${index + 1}`}
                    aria-pressed={index === currentIndex}
                    onClick={() => setPhotoIndex(index)}
                    className={`h-3 w-3 rounded-full border border-white ${index === currentIndex ? "bg-white" : "bg-black/50"}`}
                  />
                ))}
              </div>
            </>
          )}
        </div>
        {preview}
      </div>
    );
  }

  return (
    <div className={className}>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
        {visiblePhotos.map((photo, index) => (
          <button
            key={`${photo}-${index}`}
            type="button"
            onClick={() => setActivePhoto(photo)}
            className="group relative aspect-square overflow-hidden rounded-xl border border-slate-200 bg-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-600"
            aria-label={`Open ${title.toLowerCase()} ${index + 1}`}
          >
            {image(
              photo,
              index,
              "(max-width: 640px) 50vw, (max-width: 768px) 33vw, 25vw",
            )}
          </button>
        ))}
      </div>

      {preview}
    </div>
  );
}
