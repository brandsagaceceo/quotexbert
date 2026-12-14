"use client";

import JobPhotoGallery from "@/components/JobPhotoGallery";
import { useRef, useState, type TouchEvent } from "react";
import { Fragment } from "react";
import MarketingAdCard from "@/components/marketing/MarketingAdCard";
import type { MarketingAd, MarketingAdContext } from "@/lib/marketing/client";

export type JobBoardView = "professional" | "social" | "swipe";

export interface DiscoveryJob {
  id: string;
  title: string;
  category: string;
  simpleCategory?: string;
  budget: string;
  location: string;
  description: string;
  photos?: string[] | string | null;
  hasAccess: boolean;
}

export default function JobDiscoveryViews({
  jobs,
  mode,
  onPursue,
  promotion,
}: {
  jobs: DiscoveryJob[];
  mode: Exclude<JobBoardView, "professional">;
  onPursue: (id: string) => void;
  promotion?: { ad: MarketingAd; frequency: number; context: MarketingAdContext } | null;
}) {
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const [lastAdAt, setLastAdAt] = useState(0);
  const remaining = jobs.filter((job) => !skipped.has(job.id));
  const visible = mode === "swipe" ? remaining.slice(0, 1) : jobs;

  const skip = (id: string) => {
    setSkipped((current) => new Set(current).add(id));
  };
  const onTouchStart = (event: TouchEvent<HTMLElement>) => {
    touchStart.current = null;
    if (mode !== "swipe" || event.touches.length !== 1) return;
    if (
      event.target instanceof Element &&
      event.target.closest("button, a, [data-job-photo-gallery]")
    )
      return;
    const touch = event.touches[0];
    touchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  };
  const onTouchEnd = (event: TouchEvent<HTMLElement>, jobId: string) => {
    const start = touchStart.current;
    const touch = event.changedTouches[0];
    touchStart.current = null;
    if (!start || !touch) return;
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (Math.abs(deltaX) < 90 || Math.abs(deltaX) <= Math.abs(deltaY)) return;
    if (deltaX > 0) onPursue(jobId);
    else skip(jobId);
  };

  if (mode === "swipe" && visible.length === 0) {
    return (
      <div className="rounded-2xl border border-rose-100 bg-white p-8 text-center">
        <h2 className="text-xl font-bold text-slate-900">
          You&apos;re caught up
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Skipped jobs are hidden only in this browsing session.
        </p>
        <button
          type="button"
          onClick={() => { setSkipped(new Set()); setLastAdAt(0); }}
          className="mt-4 rounded-full bg-brand px-5 py-3 text-sm font-bold text-white"
        >
          Review skipped jobs
        </button>
      </div>
    );
  }

  if (mode === "swipe" && promotion && skipped.size > 0 &&
      skipped.size % promotion.frequency === 0 && lastAdAt !== skipped.size) {
    return <div className="mx-auto max-w-[600px]">
      <MarketingAdCard key={`${promotion.ad.id}-${skipped.size}`} ad={promotion.ad} context={promotion.context} onUnavailable={() => setLastAdAt(skipped.size)} />
      <button type="button" onClick={() => setLastAdAt(skipped.size)} className="mt-4 w-full rounded-full bg-brand px-5 py-3 font-bold text-white">Continue to jobs</button>
    </div>;
  }

  return (
    <div className="mx-auto grid w-full max-w-[600px] gap-5">
      {visible.map((job, index) => {
        const hasAccess = job.hasAccess === true;
        const category = job.simpleCategory || job.category;
        const location =
          job.location?.split(",")[0]?.trim() || "Area unavailable";
        return (
          <Fragment key={job.id}>
          <article
            id={`job-${job.id}`}
            onTouchStart={onTouchStart}
            onTouchEnd={(event) => onTouchEnd(event, job.id)}
            onTouchCancel={() => {
              touchStart.current = null;
            }}
            className="overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-sm"
          >
            <header className="flex items-center justify-between gap-3 px-4 py-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-brand">
                  Renovation opportunity
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {location} · {category}
                </p>
              </div>
              {!hasAccess && (
                <span className="rounded-full bg-slate-900 px-3 py-1 text-xs font-bold text-white">
                  Locked
                </span>
              )}
            </header>
            {hasAccess ? (
              <JobPhotoGallery
                photos={job.photos}
                title={job.title}
                variant="carousel"
              />
            ) : (
              <div className="flex aspect-[4/3] items-center justify-center bg-[#f7e7ed] p-8 text-center text-sm font-semibold text-brand">
                Project photos are available after access is unlocked.
              </div>
            )}
            <div className="p-4 sm:p-5">
              <h2 className="text-xl font-bold text-slate-900">
                {hasAccess ? job.title : `New ${category} job available`}
              </h2>
              <p className="mt-2 text-sm font-bold text-brand">
                {hasAccess ? job.budget : "Budget available after unlock"}
              </p>
              <p className="mt-3 whitespace-pre-line text-sm leading-6 text-slate-700">
                {hasAccess
                  ? job.description
                  : "Review the available subscription or lead-credit options to see the full project scope."}
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                {mode === "swipe" && (
                  <button
                    type="button"
                    onClick={() => skip(job.id)}
                    className="min-h-11 rounded-full border border-rose-200 px-5 text-sm font-bold text-slate-700 hover:bg-rose-50"
                  >
                    Skip
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onPursue(job.id)}
                  className="min-h-11 rounded-full bg-brand px-5 text-sm font-bold text-white hover:bg-brand-dark"
                >
                  {hasAccess ? "Review job and quote" : "Review unlock options"}
                </button>
              </div>
              {mode === "swipe" && (
                <p className="mt-3 text-xs text-slate-500">
                  Swipe left to skip, or right to review. Nothing is purchased
                  or sent automatically.
                </p>
              )}
            </div>
          </article>
          {mode === "social" && promotion && (index + 1) % promotion.frequency === 0 && index < visible.length - 1 &&
            <MarketingAdCard key={`${promotion.ad.id}-${index}`} ad={promotion.ad} context={promotion.context} />}
          </Fragment>
        );
      })}
    </div>
  );
}
