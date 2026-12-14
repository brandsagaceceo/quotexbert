"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, useState, type ReactNode, type TouchEvent } from "react";
import { PhotoWithFallback } from "@/components/PhotoWithFallback";

export default function InspirationPhotoCarousel({ images, alt, beforeAfter, renderPhoto }: {
  images: string[];
  alt: string;
  beforeAfter: boolean;
  renderPhoto: (src: string, index: number) => ReactNode;
}) {
  const [index, setIndex] = useState(0);
  const [comparing, setComparing] = useState(false);
  const [split, setSplit] = useState(50);
  const start = useRef<{ x: number; y: number } | null>(null);
  const suppressClickUntil = useRef(0);
  const current = Math.min(index, images.length - 1);
  if (!images.length) return null;
  const move = (offset: number) => setIndex((previous) => Math.max(0, Math.min(images.length - 1, previous + offset)));
  const onTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    const control = event.target instanceof Element && event.target.closest("button, input, dialog");
    start.current = !comparing && !control && event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null;
  };
  const onTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const touch = event.changedTouches[0];
    const initial = start.current;
    start.current = null;
    if (!initial || !touch) return;
    const dx = touch.clientX - initial.x;
    if (Math.abs(dx) >= 55 && Math.abs(dx) > Math.abs(touch.clientY - initial.y)) {
      suppressClickUntil.current = Date.now() + 500;
      move(dx < 0 ? 1 : -1);
    }
  };
  return <div className="relative" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onTouchCancel={() => { start.current = null; }}
    onClickCapture={(event) => {
      if (Date.now() <= suppressClickUntil.current && event.target instanceof Element && event.target.closest("a")) {
        event.preventDefault();
        event.stopPropagation();
        suppressClickUntil.current = 0;
      }
    }}>
    {comparing && images[0] && images[1] ? <div className="relative aspect-[4/5] overflow-hidden bg-[#260611]">
      <PhotoWithFallback src={images[1]} alt={`${alt}, after`} unoptimized sizes="(max-width: 600px) 100vw, 600px" className="object-cover" />
      <div className="absolute inset-0 overflow-hidden" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}>
        <PhotoWithFallback src={images[0]} alt={`${alt}, before`} unoptimized sizes="(max-width: 600px) 100vw, 600px" className="object-cover" />
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow" style={{ left: `${split}%` }} />
      <span className="absolute left-3 top-3 rounded-full bg-black/70 px-2 py-1 text-xs font-bold text-white">Before</span>
      <span className="absolute right-3 top-3 rounded-full bg-black/70 px-2 py-1 text-xs font-bold text-white">After</span>
      <label className="absolute inset-x-4 bottom-4 rounded-full bg-black/70 px-3 py-2 text-xs font-bold text-white">Compare before and after
        <input aria-label="Before and after comparison" type="range" min="0" max="100" value={split} onChange={(event) => setSplit(Number(event.target.value))} className="block w-full accent-white" />
      </label>
    </div> : renderPhoto(images[current]!, current)}
    {images.length > 1 && !comparing && <>
      <span className="absolute right-16 top-3 rounded-full bg-black/70 px-2 py-1 text-xs font-bold text-white">{current + 1} / {images.length}</span>
      {current > 0 && <button type="button" aria-label="Previous photo" onClick={() => move(-1)} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-black/65 p-2 text-white"><ChevronLeft size={20} /></button>}
      {current < images.length - 1 && <button type="button" aria-label="Next photo" onClick={() => move(1)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-black/65 p-2 text-white"><ChevronRight size={20} /></button>}
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5 rounded-full bg-black/50 px-2 py-1" aria-label={`Photo ${current + 1} of ${images.length}`}>
        {images.map((image, photoIndex) => <button key={image} type="button" aria-label={`Show photo ${photoIndex + 1}`} aria-current={photoIndex === current ? "true" : undefined} onClick={() => setIndex(photoIndex)} className={`h-2 w-2 rounded-full ${photoIndex === current ? "bg-white" : "bg-white/50"}`} />)}
      </div>
    </>}
    {beforeAfter && images.length > 1 && <button type="button" onClick={() => setComparing(!comparing)} className="absolute bottom-14 right-3 rounded-full bg-black/75 px-3 py-2 text-xs font-bold text-white">{comparing ? "View photos" : "Compare before & after"}</button>}
  </div>;
}
