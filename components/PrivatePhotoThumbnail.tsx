"use client";

import React from "react";
import Image from "next/image";
import { privatePhotoThumbnailUrl } from "@/lib/private-photo-path";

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
    <Image
      src={privatePhotoThumbnailUrl(src)}
      alt={alt}
      fill
      unoptimized
      sizes={sizes}
      className="object-cover"
      onError={(event) => {
        if (event.currentTarget.getAttribute("src") !== src)
          event.currentTarget.src = src;
      }}
    />
  );
}
