"use client";

import Image from "next/image";
import React, { useEffect, useState } from "react";

export function PhotoWithFallback({
  src,
  alt,
  sizes,
  className,
  priority = false,
  unoptimized = false,
  sourceSet,
}: {
  src: string | null | undefined;
  alt: string;
  sizes: string;
  className: string;
  priority?: boolean;
  unoptimized?: boolean;
  sourceSet?: string | undefined;
}) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => setState("loading"), [src]);
  return (
    <>
      {state !== "ready" && (
        <div
          className="absolute inset-0 flex items-center justify-center bg-slate-100 p-4 text-center text-sm text-slate-600"
          role={state === "failed" || !src ? "img" : "status"}
          aria-label={
            state === "failed" || !src ? `${alt} unavailable` : "Loading photo"
          }
        >
          {state === "failed" || !src
            ? "Photo unavailable"
            : "Loading photo..."}
        </div>
      )}
      {src && state !== "failed" && (
        <picture>
          {sourceSet && <source srcSet={sourceSet} sizes={sizes} />}
          <Image
            src={src}
            alt={alt}
            fill
            sizes={sizes}
            priority={priority}
            unoptimized={unoptimized}
            onLoad={() => setState("ready")}
            onError={() => setState("failed")}
            className={className}
          />
        </picture>
      )}
    </>
  );
}
