"use client";

import { PhotoWithFallback } from "@/components/PhotoWithFallback";
import { Maximize2, Minus, Plus, X } from "lucide-react";
import { useRef, useState, type TouchEvent } from "react";

type View = { scale: number; x: number; y: number };
type Gesture =
  | { kind: "pinch"; distance: number; view: View }
  | { kind: "pan"; x: number; y: number; view: View };

const initialView: View = { scale: 1, x: 0, y: 0 };
const clampScale = (value: number) => Math.min(4, Math.max(1, value));

export default function InspirationPhotoViewer({
  src,
  alt,
}: {
  src: string;
  alt: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [view, setView] = useState(initialView);

  const limitView = (next: View): View => {
    const scale = clampScale(next.scale);
    const bounds = stage.current?.getBoundingClientRect();
    const maxX = ((bounds?.width ?? 0) * (scale - 1)) / 2;
    const maxY = ((bounds?.height ?? 0) * (scale - 1)) / 2;
    return {
      scale,
      x: Math.max(-maxX, Math.min(maxX, next.x)),
      y: Math.max(-maxY, Math.min(maxY, next.y)),
    };
  };

  const onTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const first = event.touches[0];
    const second = event.touches[1];
    if (event.touches.length === 2 && first && second) {
      const distance = Math.hypot(
        first.clientX - second.clientX,
        first.clientY - second.clientY,
      );
      gesture.current = distance > 0 ? { kind: "pinch", distance, view } : null;
    } else if (event.touches.length === 1 && first && view.scale > 1) {
      gesture.current = {
        kind: "pan",
        x: first.clientX,
        y: first.clientY,
        view,
      };
    } else {
      gesture.current = null;
    }
  };

  const onTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    const current = gesture.current;
    const first = event.touches[0];
    const second = event.touches[1];
    if (!current || !first) return;
    if (current.kind === "pinch" && event.touches.length === 2 && second) {
      const distance = Math.hypot(
        first.clientX - second.clientX,
        first.clientY - second.clientY,
      );
      setView(
        limitView({
          ...current.view,
          scale: (current.view.scale * distance) / current.distance,
        }),
      );
    } else if (current.kind === "pan" && event.touches.length === 1) {
      setView(
        limitView({
          ...current.view,
          x: current.view.x + first.clientX - current.x,
          y: current.view.y + first.clientY - current.y,
        }),
      );
    }
  };

  return (
    <>
      <button
        type="button"
        aria-label={`Enlarge photo: ${alt}`}
        onClick={() => {
          setView(initialView);
          dialog.current?.showModal();
        }}
        className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#260611]/70 text-white hover:bg-[#260611]"
      >
        <Maximize2 size={19} aria-hidden="true" />
      </button>
      <dialog
        ref={dialog}
        aria-label={`Photo viewer: ${alt}`}
        onClose={() => {
          gesture.current = null;
          setView(initialView);
        }}
        className="m-auto h-dvh max-h-none w-screen max-w-none bg-[#18080d] p-0 text-white backdrop:bg-black/80"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between gap-2 p-3">
            <p className="text-sm">Pinch or use the controls to zoom</p>
            <button
              type="button"
              aria-label="Close photo viewer"
              onClick={() => dialog.current?.close()}
              className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"
            >
              <X size={22} aria-hidden="true" />
            </button>
          </div>
          <div
            ref={stage}
            className="relative min-h-0 flex-1 touch-none overflow-hidden"
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={() => {
              gesture.current = null;
            }}
            onTouchCancel={() => {
              gesture.current = null;
            }}
          >
            <div
              className="absolute inset-0"
              style={{
                transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
              }}
            >
              <PhotoWithFallback
                src={src}
                alt={alt}
                sizes="100vw"
                className="object-contain"
                unoptimized
              />
            </div>
          </div>
          <div className="flex items-center justify-center gap-3 p-3">
            <button
              type="button"
              aria-label="Zoom out"
              disabled={view.scale <= 1}
              onClick={() =>
                setView(limitView({ ...view, scale: view.scale - 0.5 }))
              }
              className="flex h-11 w-11 items-center justify-center rounded-full border border-white/40 disabled:opacity-40"
            >
              <Minus size={20} aria-hidden="true" />
            </button>
            <span aria-live="polite" className="min-w-16 text-center text-sm">
              {Math.round(view.scale * 100)}%
            </span>
            <button
              type="button"
              aria-label="Zoom in"
              disabled={view.scale >= 4}
              onClick={() =>
                setView(limitView({ ...view, scale: view.scale + 0.5 }))
              }
              className="flex h-11 w-11 items-center justify-center rounded-full border border-white/40 disabled:opacity-40"
            >
              <Plus size={20} aria-hidden="true" />
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
