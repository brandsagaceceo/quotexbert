// LIVE PRODUCTION ROUTE — /
// Homepage with AI estimator (EstimatorMain). Edit THIS file for homepage changes.
"use client";

import { useState, useEffect, useRef } from "react";
import HomepageJourneyCarousel from "@/components/HomepageJourneyCarousel";
import { EstimatorMain } from "@/components/EstimatorMain";
import { EstimateResults, type EstimateResultData } from "@/components/EstimateResults";
import { AttachResultToProject } from "@/components/AttachResultToProject";
import { HowItWorksSection } from "@/components/HowItWorksSection";
import { LocalBusinessSchema } from "@/components/LocalBusinessSchema";
import { useAuth } from "@/lib/hooks/useAuth";
import { trackEstimateComplete, trackCTAClick } from "@/components/GoogleAnalytics";
import { trackSignUpModalShown, trackCreateAccountClicked } from "@/lib/tracking";
import { useToast } from "@/components/ToastProvider";
import { queueEstimateForSignIn, resumePendingEstimate, uploadEstimatePhotos } from "@/lib/estimate-handoff";
import MarketingSinglePlacement from "@/components/marketing/MarketingSinglePlacement";

export default function Home() {
  const [estimateResult, setEstimateResult] = useState<any>(null);
  const [estimatePhotos, setEstimatePhotos] = useState<string[]>([]);
  const [hasUsedFree, setHasUsedFree] = useState(false);
  const [showSignUpGate, setShowSignUpGate] = useState(false);
  const [savingEstimate, setSavingEstimate] = useState(false);
  const [savedEstimate, setSavedEstimate] = useState<{ result: unknown; id: string; homeownerId: string; photos: string[] } | null>(null);
  const estimateSave = useRef<{ result: unknown; homeownerId: string; id: string; photos: string[] } | null>(null);
  const { authUser: user, isSignedIn } = useAuth();
  const toast = useToast();

  // Read localStorage on mount to know if this visitor already used their free estimate
  useEffect(() => {
    setHasUsedFree(localStorage.getItem('estimateUsed') === '1');
  }, []);

  // When user signs in, clear the guest gate so returning users aren't blocked
  useEffect(() => {
    if (isSignedIn) {
      localStorage.removeItem('estimateUsed');
      setHasUsedFree(false);
    }
  }, [isSignedIn]);

  // Attach-after-auth: if the homeowner clicked "Save Estimate" while signed out,
  // the estimate was preserved in localStorage before redirecting to sign-in. Once
  // they're back and signed in, finish the save automatically — no need to redo
  // the estimate or click Save again.
  useEffect(() => {
    if (!isSignedIn || !user?.id) return;
    let active = true;
    resumePendingEstimate(user.id)
      .then((saved) => {
        if (active && saved) {
          toast.success('Your estimate was saved to Profile > AI Estimates.');
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          toast.error(cause instanceof Error
            ? cause.message
            : 'Your estimate was not cleared. Refresh to retry saving.');
        }
      });
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignedIn, user?.id]);

  // Block the estimator for unauthenticated visitors who have already used their 1 free estimate
  const isEstimatorBlocked = !isSignedIn && hasUsedFree;

  const handleShowSignUpGate = () => {
    setShowSignUpGate(true);
    trackSignUpModalShown('estimator_gate');
  };

  const handleGetContractorBids = () => {
    trackCTAClick('estimate_results', 'Get Contractor Bids');
    trackCreateAccountClicked('estimate_results');
    
    // Save estimate data to localStorage before redirecting
    if (estimateResult) {
      const estimateData = {
        projectDescription: estimateResult.summary,
        min: estimateResult.totals?.total_low || 0,
        max: estimateResult.totals?.total_high || 0,
        handoffPhotos: savedEstimate && savedEstimate.result === estimateResult && savedEstimate.homeownerId === user?.id
          ? savedEstimate.photos : estimatePhotos,
        scope: estimateResult.scope || [],
        lineItems: estimateResult.line_items || [],
        aiEstimateId: savedEstimate && savedEstimate.result === estimateResult && savedEstimate.homeownerId === user?.id ? savedEstimate.id : undefined,
      };
      try {
        if (localStorage.getItem('estimate_data') &&
            !confirm('Another estimate is waiting in this browser. Replace it with this estimate?')) {
          return;
        }
        localStorage.setItem('estimate_data', JSON.stringify(estimateData));
      } catch {
        toast.error('Your browser could not preserve this estimate for your project. Keep this page open and allow browser storage before continuing.');
        return;
      }
    }
    
    if (isSignedIn) {
      window.location.href = '/create-lead';
    } else {
      window.location.href = '/sign-up?redirect_url=%2Fcreate-lead';
    }
  };

  // Maps the current /api/estimate result (EstimateResultData shape) onto the
  // existing AI-estimate persistence system's expected save payload — reuses
  // /api/ai-estimates/save (creates an AIEstimate row) which is exactly what
  // Profile > AI Estimates reads from. No new persistence system is created.
  const buildSaveEstimatePayload = () => ({
    description: estimateResult?.summary || 'Renovation project estimate',
    minCost: estimateResult?.totals?.total_low || 0,
    maxCost: estimateResult?.totals?.total_high || 0,
    confidence: Math.round((estimateResult?.confidence || 0) * 100),
    aiPowered: true,
    enhancedDescription: estimateResult?.summary || null,
    factors: estimateResult?.scope || [],
    reasoning: null,
    hasVoice: false,
    imageCount: 0,
    images: [],
    items: estimateResult?.line_items?.map((item: EstimateResultData["line_items"][number]) => ({
      category: "Renovation",
      description: item.name,
      minCost: item.material_cost + item.labor_cost,
      maxCost: item.material_cost + item.labor_cost,
      quantity: item.qty,
      unit: item.unit,
      notes: item.notes ?? null,
    })),
  });

  const handleSaveEstimate = async () => {
    if (!estimateResult) {
      toast.error('Generate an estimate first, then save it.');
      return;
    }

    if (!isSignedIn) {
      // Preserve the estimate so it isn't lost — attach it automatically once
      // the homeowner finishes signing in/up (see the effect above).
      try {
        queueEstimateForSignIn({ ...buildSaveEstimatePayload(), handoffPhotos: estimatePhotos });
      } catch {
        toast.error('Your browser could not preserve this estimate. Keep this page open and allow browser storage before signing in.');
        return;
      }
      toast.error('Please sign in to save your estimate — we\'ll save it automatically once you\'re signed in.');
      setTimeout(() => { window.location.href = '/sign-in?redirect_url=%2F'; }, 1200);
      return;
    }

    setSavingEstimate(true);
    try {
      if (!user?.id) throw new Error("Your account is still loading. Please try again.");
      if (!estimateSave.current || estimateSave.current.result !== estimateResult || estimateSave.current.homeownerId !== user.id) {
        estimateSave.current = { result: estimateResult, homeownerId: user.id, id: crypto.randomUUID(), photos: [...estimatePhotos] };
      }
      const pending = estimateSave.current;
      const photos = await uploadEstimatePhotos(pending.photos, (index, url) => {
        pending.photos[index] = url;
      });
      const response = await fetch('/api/ai-estimates/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...buildSaveEstimatePayload(), homeownerId: user.id, clientRequestId: pending.id, images: photos, imageCount: photos.length }),
      });
      const data = await response.json();
      if (response.ok && data.success && typeof data.estimate?.id === 'string' && data.estimate.id) {
        setSavedEstimate({ result: estimateResult, id: data.estimate.id, homeownerId: user.id, photos });
        toast.success('Estimate saved! Find it anytime in Profile > AI Estimates.');
        trackCTAClick('estimate_results', 'Save Estimate');
      } else {
        toast.error(data.error || 'Failed to save your estimate. Please try again.');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save your estimate. Please check your connection and try again.');
    } finally {
      setSavingEstimate(false);
    }
  };

  const handleEstimateComplete = async (result: any, photos: string[]) => {
    setEstimateResult(result);
    setEstimatePhotos(photos);
    trackEstimateComplete(result?.total);

    // Track Custom EstimateCompleted event for Meta Pixel (Requirement 2)
    try {
      const { trackEstimateCompleted } = await import("@/lib/metaPixel");
      const estimateAmount = result?.totals?.total_high || result?.total || 0;
      trackEstimateCompleted(estimateAmount, result?.id || `est_${Date.now()}`);
    } catch (trackErr) {
      console.error("Meta Pixel EstimateCompleted tracking failed on homepage:", trackErr);
    }

    // Mark free estimate as used for unauthenticated visitors
    if (!isSignedIn) {
      localStorage.setItem('estimateUsed', '1');
      setHasUsedFree(true);
    }
  };

  return (
    <>
      {/* Enhanced JSON-LD Structured Data */}
      <LocalBusinessSchema googleBusinessUrl="YOUR_GOOGLE_BUSINESS_URL_HERE" />

      {/* ── Sign-Up Gate Modal ── shown when a guest tries a 2nd estimate ── */}
      {showSignUpGate && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm overflow-y-auto safe-area-top safe-area-bottom"
          onClick={(e) => { if (e.target === e.currentTarget) setShowSignUpGate(false); }}
        >
          <div className="relative bg-white rounded-xl sm:rounded-2xl shadow-2xl max-w-md w-full p-5 sm:p-8 text-center my-6 sm:my-0">
            {/* Close */}
            <button
              onClick={() => setShowSignUpGate(false)}
              className="absolute top-3 right-3 sm:top-4 sm:right-4 text-slate-400 hover:text-slate-600 text-2xl leading-none"
              aria-label="Close"
            >
              ×
            </button>

            {/* Icon */}
            <div className="text-4xl sm:text-5xl mb-3 sm:mb-4">🎉</div>

            {/* Heading */}
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 mb-2">
              You've used your free estimate!
            </h2>
            <p className="text-slate-600 mb-4 sm:mb-6 text-xs sm:text-sm leading-relaxed">
              Create a <strong>free account</strong> to unlock unlimited AI estimates, save your projects, and get bids from verified GTA contractors.
            </p>

            {/* Benefit list */}
            <ul className="text-left text-xs sm:text-sm text-slate-700 space-y-1.5 sm:space-y-2 mb-5 sm:mb-7">
              {[
                "♾️  Unlimited AI renovation estimates",
                "💾  Save & revisit past estimates",
                "📬  Post jobs to GTA-area verified contractors",
                "💬  Direct messaging with contractors",
              ].map((b) => (
                <li key={b} className="flex items-start gap-2">
                  <span>{b}</span>
                </li>
              ))}
            </ul>

            {/* CTAs */}
            <a
              href="/sign-up"
              onClick={() => trackCreateAccountClicked('signup_gate_modal')}
              data-track="create_account_clicked"
              className="block w-full bg-brand hover:bg-brand-dark text-white font-bold py-3 sm:py-3.5 rounded-lg sm:rounded-xl text-sm sm:text-base transition mb-2 sm:mb-3"
            >
              Create Free Account →
            </a>
            <a
              href={`/sign-in?redirect_url=${encodeURIComponent('/')}`}
              className="block w-full text-slate-600 hover:text-rose-600 text-xs sm:text-sm font-medium transition"
            >
              Already have an account? Sign in
            </a>
          </div>
        </div>
      )}

      <div className="min-h-screen bg-white pb-safe md:pb-0">
        <span id="instant-quote" aria-hidden="true" className="absolute" />
        <section id="get-estimate" className="bg-gradient-to-br from-rose-50 via-white to-rose-50 px-4 py-10 sm:py-14">
          <div className="mx-auto grid max-w-6xl items-start gap-8 lg:grid-cols-2 lg:gap-14">
            <div className="lg:sticky lg:top-24 lg:pt-12">
              <h1 className="text-4xl font-black tracking-tight text-slate-900 sm:text-5xl lg:text-6xl">
                Take a Picture. Get an Instant Home Renovation Estimate.
              </h1>
              <p className="mt-5 max-w-xl text-lg leading-relaxed text-slate-600">
                Upload a photo, explore renovation costs, and connect with local contractors.
              </p>
              <a href="/create-lead" className="mt-6 inline-flex min-h-11 items-center rounded-xl border border-brand px-6 py-3 font-bold text-brand hover:bg-rose-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
                Post a Job
              </a>
              <p className="mt-5 text-sm text-slate-600">An estimate is a starting range, not a contractor's final quote.</p>
            </div>
            <div id="estimator-tool" data-estimator className="scroll-mt-24">
              <EstimatorMain
                onEstimateComplete={handleEstimateComplete}
                userId={user?.id || undefined}
                isBlocked={isEstimatorBlocked}
                onBlocked={handleShowSignUpGate}
              />
            </div>
          </div>
        </section>

        {estimateResult && (
          <section id="estimate-results" className="w-full overflow-hidden bg-white py-8 sm:py-12">
            <EstimateResults
              data={estimateResult}
              onGetContractorBids={handleGetContractorBids}
              onSaveEstimate={handleSaveEstimate}
              savingEstimate={savingEstimate}
            />
            {isSignedIn && user?.role === 'homeowner' && savedEstimate && savedEstimate.result === estimateResult && savedEstimate.homeownerId === user.id && (
              <div className="mx-auto max-w-5xl px-4">
                <AttachResultToProject key={`${user.id}:${savedEstimate.id}`} ownerId={user.id} resultId={savedEstimate.id} kind="estimate" />
              </div>
            )}
          </section>
        )}

        <HowItWorksSection />
        <MarketingSinglePlacement placement="homepage" />

        <section className="mx-auto max-w-5xl px-4 py-10 sm:py-14" aria-label="Explore QuoteXbert">
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 p-6">
              <h2 className="text-xl font-bold text-slate-900">For homeowners</h2>
              <p className="mt-2 text-sm text-slate-600">Share your project and connect with local contractors.</p>
              <a href="/create-lead" className="mt-4 inline-flex min-h-11 items-center font-bold text-brand hover:underline">Post a Job &rarr;</a>
            </div>
            <div className="rounded-2xl border border-slate-200 p-6">
              <h2 className="text-xl font-bold text-slate-900">For contractors</h2>
              <p className="mt-2 text-sm text-slate-600">Find renovation opportunities in your area.</p>
              <a href={isSignedIn && user?.role === 'contractor' ? "/contractor/jobs" : "/contractors/join"} className="mt-4 inline-flex min-h-11 items-center font-bold text-brand hover:underline">
                {isSignedIn && user?.role === 'contractor' ? "Find local jobs" : "Join as a contractor"} &rarr;
              </a>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-12" aria-label="Explore renovation tools">
          <HomepageJourneyCarousel />
          <nav aria-label="More renovation tools" className="mt-6 flex flex-wrap gap-3">
            {[
              { href: "/renovation-calculator", label: "Renovation calculators" },
              { href: "/renovation-costs", label: "Renovation cost guides" },
              { href: "/ai-renovation-check", label: "Renovation inspector" },
              { href: "/contractor-leads", label: "Contractor leads" },
              { href: "/guides", label: "Learning center" },
            ].map(({ href, label }) => (
              <a key={href} href={href} className="inline-flex min-h-11 items-center rounded-xl border border-rose-200 px-4 py-2 text-sm font-bold text-brand hover:bg-rose-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
                {label}
              </a>
            ))}
          </nav>
        </section>
      </div>
    </>
  );
}
