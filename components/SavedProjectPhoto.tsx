"use client";

import React from "react";
import Image from "next/image";
import { privatePhotoThumbnailUrl } from "@/lib/private-photo-path";

export function SavedProjectPhoto({ src, alt }: { src: string; alt: string }) {
  return (
    <Image
      src={privatePhotoThumbnailUrl(src)}
      alt={alt}
      fill
      unoptimized
      sizes="(max-width: 640px) 50vw, 288px"
      className="object-cover"
      onError={(event) => {
        if (event.currentTarget.getAttribute("src") !== src)
          event.currentTarget.src = src;
      }}
    />
  );
}
