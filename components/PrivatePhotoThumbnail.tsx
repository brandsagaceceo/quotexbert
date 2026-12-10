"use client";

import React from "react";
import { privatePhotoResponsiveSourceSet, privatePhotoThumbnailUrl } from "@/lib/private-photo-path";

export function PrivatePhotoThumbnail({
  src,
  alt,
  sizes = "(max-width: 640px) 50vw, 288px",
}: {
  src: string;
  alt: string;
  sizes?: string;
}) {
  return (
    <img
      alt={alt}
      sizes={sizes}
      srcSet={privatePhotoResponsiveSourceSet(src)}
      src={privatePhotoThumbnailUrl(src)}
      loading="lazy"
      decoding="async"
      className="absolute inset-0 h-full w-full object-cover"
      onError={(event) => {
        if (event.currentTarget.getAttribute("src") !== src) {
          event.currentTarget.removeAttribute("srcset");
          event.currentTarget.src = src;
        }
      }}
    />
  );
}
