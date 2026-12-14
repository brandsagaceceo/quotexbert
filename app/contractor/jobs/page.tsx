// LIVE PRODUCTION ROUTE — /contractor/jobs
// Contractor job board: browse and accept leads.
"use client";

import { useState, useEffect, useRef, Suspense, Fragment } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ALL_CATEGORIES, SIMPLE_CATEGORIES, normalizeCategory } from "@/lib/categories";
import { ContractorOnboardingPopup } from "@/components/ContractorOnboardingPopup";
import JobPhotoGallery from "@/components/JobPhotoGallery";
import { canAcceptJob, isUnlimitedTestContractor } from "@/lib/god-access";
import { useJobNotifications, type Job } from "@/lib/hooks/useJobNotifications";
import { useToast } from "@/components/ToastProvider";
import LoadingState from "@/components/ui/LoadingState";
import { UrgencyBadge } from "@/components/UrgencyBadge";
import { formatDistanceToNow } from "date-fns";
import { ContractorMetricsCard } from "@/components/ContractorMetricsCard";
import JobDiscoveryViews, { type JobBoardView } from "@/components/contractor/JobDiscoveryViews";
import MarketingAdCard, { useMarketingAd } from "@/components/marketing/MarketingAdCard";
import type { MarketingAdContext } from "@/lib/marketing/client";

interface JobFilters {
  category?: string;
  minBudget?: number | undefined;
  maxBudget?: number | undefined;
  location?: string;
  search?: string;
  sortBy?: 'newest' | 'budget-high' | 'budget-low';
  urgency?: 'hot' | 'active' | 'older';
}

function ContractorJobsContent() {
  const socialModesEnabled = process.env.NEXT_PUBLIC_JOB_BOARD_SOCIAL_MODES_ENABLED === "true";
  const [jobs, setJobs] = useState<any[]>([]);
  const [filteredJobs, setFilteredJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const jobsRequestId = useRef(0);
  const [message, setMessage] = useState<string>('');
  const [expandedJob, setExpandedJob] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState<string | null>(null);
  const [creditUnlockEnabled, setCreditUnlockEnabled] = useState(false);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const [acceptanceModal, setAcceptanceModal] = useState<{jobId: string; title: string} | null>(null);
  const [filters, setFilters] = useState<JobFilters>({});
  const [showFilters, setShowFilters] = useState(false);
  const [showOnboardingPopup, setShowOnboardingPopup] = useState(false);
  const [newJobAlert, setNewJobAlert] = useState<any | null>(null);
  const [showEmailNudge, setShowEmailNudge] = useState(false);
  const { authUser: user, isSignedIn } = useAuth();
  const router = useRouter();
  const toast = useToast();

  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [highlightedJobId, setHighlightedJobId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<JobBoardView>("professional");
  const pendingReviewJob = useRef<string | null>(null);
  const lastHighlightedJobId = useRef<string | null>(null);
  const searchParams = useSearchParams();
  const adContext: MarketingAdContext = { placement: "job_board", specialty: filters.category || null };
  const promotion = useMarketingAd(adContext);

  useEffect(() => {
    setViewMode("professional");
    if (!socialModesEnabled || !user?.id || searchParams.get("highlight")) return;
    try {
      const saved = localStorage.getItem(`quotexbert:job-board-view:${user.id}`);
      if (saved === "social" || saved === "swipe" || saved === "professional") setViewMode(saved);
    } catch (error) {
      console.error("[JOB_BOARD] Could not restore the view preference", error);
    }
  }, [socialModesEnabled, user?.id, searchParams]);

  useEffect(() => {
    if (viewMode !== "professional" || !pendingReviewJob.current) return;
    const element = document.getElementById(`job-${pendingReviewJob.current}`);
    if (element) {
      pendingReviewJob.current = null;
      element.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [viewMode, filteredJobs]);

  const chooseViewMode = (mode: JobBoardView) => {
    setViewMode(mode);
    if (!user?.id) return;
    try {
      localStorage.setItem(`quotexbert:job-board-view:${user.id}`, mode);
    } catch (error) {
      console.error("[JOB_BOARD] Could not save the view preference", error);
      toast.warning("Your view choice could not be saved in this browser.", { title: "Preference not saved" });
    }
  };

  const reviewJob = (id: string) => {
    pendingReviewJob.current = id;
    setExpandedJob(id);
    setViewMode("professional");
  };

  // Read highlight param and scroll+highlight after jobs load
  useEffect(() => {
    const highlightId = searchParams?.get('highlight');
    if (!highlightId) {
      lastHighlightedJobId.current = null;
      return;
    }
    if (loading || lastHighlightedJobId.current === highlightId) return;
    if (socialModesEnabled && viewMode !== "professional") {
      setViewMode("professional");
      return;
    }
    const el = document.getElementById(`job-${highlightId}`);
    if (el) {
      lastHighlightedJobId.current = highlightId;
      setHighlightedJobId(highlightId);
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('ring-4', 'ring-rose-500', 'ring-offset-2');
      setTimeout(() => {
        el.classList.remove('ring-4', 'ring-rose-500', 'ring-offset-2');
        setHighlightedJobId(null);
      }, 4000);
    }
  }, [loading, searchParams, filteredJobs, socialModesEnabled, viewMode]);

  useEffect(() => {
    fetchJobs();
    fetchSubscriptions();
    fetchEmailNudge();

    // Mark onboarding checklist: contractor has viewed the jobs page
    if (typeof window !== 'undefined') {
      localStorage.setItem('checklist_viewed_jobs', '1');
    }
    
    // Check if this is a new contractor (show popup once)
    const hasSeenOnboarding = localStorage.getItem('contractor_seen_onboarding');
    const userCreatedRecently = user && checkIfNewUser(user);
    
    if (!hasSeenOnboarding && userCreatedRecently && subscriptions.length === 0) {
      // Show popup after a short delay for better UX
      setTimeout(() => {
        setShowOnboardingPopup(true);
        localStorage.setItem('contractor_seen_onboarding', 'true');
      }, 1500);
    }
  }, [user]);

  const checkIfNewUser = (user: any) => {
    // Check if user was created in the last 7 days
    if (user.createdAt) {
      const createdDate = new Date(user.createdAt);
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      return createdDate > sevenDaysAgo;
    }
    return false;
  };

  const fetchSubscriptions = async () => {
    if (!user) return;
    try {
      const response = await fetch(`/api/subscriptions?contractorId=${user.id}`);
      const data = await response.json();
      if (data.success) {
        setSubscriptions(data.subscriptions || []);
      }
    } catch (error) {
      console.error("Error fetching subscriptions:", error);
    }
  };

  const fetchEmailNudge = async () => {
    if (!user?.id) return;
    // Only show nudge once per session; dismissed state persisted in sessionStorage
    if (sessionStorage.getItem('emailNudgeDismissed')) return;
    try {
      const res = await fetch(`/api/notifications/settings?userId=${user.id}`);
      if (res.ok) {
        const prefs = await res.json();
        if (prefs.notifyJobEmail === false) setShowEmailNudge(true);
      }
    } catch {
      // non-critical — ignore
    }
  };

  useEffect(() => {
    applyFilters();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs, filters, subscriptions]);

  const applyFilters = () => {
    let filtered = [...jobs];

    if (filters.search) {
      const searchLower = filters.search.toLowerCase();
      filtered = filtered.filter(job => 
        job.title?.toLowerCase().includes(searchLower) ||
        job.description?.toLowerCase().includes(searchLower) ||
        job.category?.toLowerCase().includes(searchLower) ||
        job.location?.toLowerCase().includes(searchLower)
      );
    }

    if (filters.category) {
      filtered = filtered.filter(job => normalizeCategory(job.category) === filters.category);
    }

    if (filters.minBudget) {
      filtered = filtered.filter(job => {
        const budgetStr = job.budget?.replace(/[^0-9]/g, '');
        const budget = parseInt(budgetStr) || 0;
        return budget >= filters.minBudget!;
      });
    }

    if (filters.maxBudget) {
      filtered = filtered.filter(job => {
        const budgetStr = job.budget?.replace(/[^0-9]/g, '');
        const budget = parseInt(budgetStr) || 0;
        return budget <= filters.maxBudget!;
      });
    }

    if (filters.location) {
      const locationLower = filters.location.toLowerCase();
      filtered = filtered.filter(job => 
        job.location?.toLowerCase().includes(locationLower)
      );
    }

    // Filter by urgency
    if (filters.urgency) {
      filtered = filtered.filter(job => {
        const minutesAgo = (Date.now() - new Date(job.createdAt).getTime()) / 60000;
        if (filters.urgency === 'hot') return minutesAgo <= 30;
        if (filters.urgency === 'active') return minutesAgo > 30 && minutesAgo <= 360;
        if (filters.urgency === 'older') return minutesAgo > 360;
        return true;
      });
    }

    // ── Priority matching: annotate each job with _matchType ──────────────────
    // Only applies when no explicit category filter is set (user hasn't narrowed manually)
    const normalizedContractorCats = subscriptions
      .filter(sub => sub.status === 'active')
      .map(sub => normalizeCategory(sub.category));

    const isHandymanContractor = normalizedContractorCats.includes('Handyman');

    filtered = filtered.map(job => {
      const jobCat = normalizeCategory(job.category);
      let _matchType: 'exact' | 'partial' | 'fallback';

      if (normalizedContractorCats.includes(jobCat)) {
        _matchType = 'exact';
      } else if (jobCat === 'Handyman' || isHandymanContractor) {
        _matchType = 'partial';
      } else {
        _matchType = 'fallback';
      }

      return { ...job, _matchType };
    });

    // Apply sorting
    if (filters.sortBy === 'newest') {
      filtered = filtered.sort((a, b) => 
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    } else if (filters.sortBy === 'budget-high') {
      filtered = filtered.sort((a, b) => {
        const budgetA = parseInt(a.budget?.replace(/[^0-9]/g, '') || '0');
        const budgetB = parseInt(b.budget?.replace(/[^0-9]/g, '') || '0');
        return budgetB - budgetA;
      });
    } else if (filters.sortBy === 'budget-low') {
      filtered = filtered.sort((a, b) => {
        const budgetA = parseInt(a.budget?.replace(/[^0-9]/g, '') || '0');
        const budgetB = parseInt(b.budget?.replace(/[^0-9]/g, '') || '0');
        return budgetA - budgetB;
      });
    } else if (!filters.category) {
      // No manual sort or category filter — apply priority ordering
      const order = { exact: 0, partial: 1, fallback: 2 } as const;
      filtered = filtered.sort((a, b) => order[a._matchType as keyof typeof order] - order[b._matchType as keyof typeof order]);
    }

    // Cap at 50 to keep the board readable
    filtered = filtered.slice(0, 50);

    setFilteredJobs(filtered);
  };

  const handleFilterChange = (newFilters: Partial<JobFilters>) => {
    setFilters(prev => ({ ...prev, ...newFilters }));
  };

  const clearFilters = () => {
    setFilters({});
  };

  const fetchJobs = async () => {
    const requestId = ++jobsRequestId.current;
    setLoading(true);
    setLoadError(null);
    setMessage('');
    try {
      if (!user?.id) {
        setJobs([]);
        setMessage("Please sign in to view jobs.");
        return;
      }
      
      const contractorId = user.id;
      const response = await fetch(`/api/jobs?contractorId=${contractorId}`);
      if (!response.ok) {
        throw new Error(`Unable to load jobs (HTTP ${response.status}). Please try again.`);
      }

      const data: unknown = await response.json();
      if (requestId !== jobsRequestId.current) return;
      if (Array.isArray(data)) {
        setJobs(data);
        setCreditUnlockEnabled(false);
      } else if (data && typeof data === 'object' && 'jobs' in data && Array.isArray(data.jobs)) {
        setJobs(data.jobs);
        setCreditUnlockEnabled(
          'creditUnlockEnabled' in data && data.creditUnlockEnabled === true,
        );
        setMessage('message' in data && typeof data.message === 'string' ? data.message : '');
      } else {
        throw new Error("The job service returned an invalid response. Please try again.");
      }
    } catch (error) {
      if (requestId !== jobsRequestId.current) return;
      console.error("Error fetching jobs:", error);
      setJobs([]);
      setLoadError(
        error instanceof SyntaxError
          ? "The job service returned an unreadable response. Please try again."
          : error instanceof Error && error.message.trim()
          ? error.message
          : "Error loading jobs. Please try again."
      );
    } finally {
      if (requestId === jobsRequestId.current) setLoading(false);
    }
  };

  const unlockLead = async (jobId: string) => {
    setUnlocking(jobId);
    try {
      const quoteResponse = await fetch("/api/contractor/lead-credits/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadId: jobId, action: "quote" }),
      });
      const quote = await quoteResponse.json();
      if (!quoteResponse.ok) {
        throw new Error(quote.error || "Unable to check the lead-credit price.");
      }

      if (quote.included || quote.alreadyUnlocked) {
        await fetchJobs();
        return;
      }
      if (!Number.isSafeInteger(quote.requiredCredits) || quote.requiredCredits <= 0) {
        throw new Error("The lead-credit service returned an invalid price.");
      }

      const availableCredits = Number.isSafeInteger(quote.usableLeadCredits)
        ? quote.usableLeadCredits
        : 0;
      if (
        !window.confirm(
          `Unlock this lead for ${quote.requiredCredits.toLocaleString("en-CA")} credits? ` +
            `Available lead credits: ${availableCredits.toLocaleString("en-CA")}.`,
        )
      ) {
        return;
      }

      const response = await fetch("/api/contractor/lead-credits/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadId: jobId,
          action: "unlock",
          quotedCredits: quote.requiredCredits,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Unable to unlock this lead.");
      }

      await fetchJobs();
      toast.success(
        result.creditsCharged
          ? `Unlocked for ${result.creditsCharged.toLocaleString("en-CA")} credits.`
          : "This lead is available with your current access.",
        { title: "Lead unlocked" },
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to unlock this lead.",
        { title: "Lead unlock failed" },
      );
    } finally {
      setUnlocking(null);
    }
  };

  // Real-time job notifications
  useJobNotifications({
    userId: user?.id || '',
    enabled: isSignedIn && !!user,
    pollInterval: 30000, // Check every 30 seconds
    onNewJob: (job: Job) => {
      // Refresh jobs list
      fetchJobs();
      
      // Show alert banner for matching jobs
      if (subscriptions.some(sub => normalizeCategory(sub.category) === normalizeCategory(job.category) && sub.status === 'active')) {
        setNewJobAlert(job);
        setTimeout(() => setNewJobAlert(null), 60000); // Hide after 1 minute
      }
      
      // Show toast notification
      toast.success(`${job.title} - ${job.budget} in ${job.location}`, {
        title: '🎉 New Job Available!',
        duration: 10000,
        action: {
          label: 'View Job',
          onClick: () => {
            if (socialModesEnabled && viewMode !== "professional") {
              reviewJob(job.id);
              return;
            }
            const element = document.getElementById(`job-${job.id}`);
            element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            element?.classList.add('ring-4', 'ring-green-500');
            setTimeout(() => {
              element?.classList.remove('ring-4', 'ring-green-500');
            }, 3000);
          }
        }
      });
    }
  });

  const acceptJob = async (jobId: string, acceptanceData?: {message?: string}, resume = false) => {
    setAccepting(jobId);
    
    // Find the job to check its category
    const job = jobs.find(j => j.id === jobId);
    if (!job) {
      toast.error('Job not found', { title: 'Error', duration: 5000 });
      setAccepting(null);
      return;
    }

    // The authenticated jobs API computes category access from current server-side
    // entitlements. The accept API rechecks it before writing anything.
    const hasAccess = canAcceptJob(user?.email, job.hasAccess === true);

    if (!hasAccess) {
      toast.warning(`You must be subscribed to the "${job.category}" category to accept jobs.`, {
        title: 'Subscription Required',
        duration: 6000,
        action: { label: 'View Subscriptions', onClick: () => router.push('/contractor/subscriptions') }
      });
      setAccepting(null);
      return;
    }

    if (!user?.id) {
      toast.warning('Please sign in to accept jobs', { title: 'Authentication Required', duration: 5000 });
      setAccepting(null);
      return;
    }

    try {
      const response = await fetch(`/api/jobs/${jobId}/accept`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: acceptanceData?.message,
        })
      });

      const result = await response.json();

      if (response.ok) {
        // Refresh jobs list
        fetchJobs();
        setAcceptanceModal(null);
        
        // Show success toast
        toast.success('You can now send quotes through messages. Redirecting to conversation...', {
          title: resume ? 'Opening Conversation' : '✅ Job Accepted Successfully!',
          duration: 4000
        });

        // Mark onboarding checklist: accepted first job
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem('checklist_accepted_job', '1');
          } catch (error) {
            console.error('Error updating contractor checklist:', error);
          }
        }
        
        // Redirect to messages page with specific thread
        const redirectUrl = result.redirectUrl || '/messages';
        setTimeout(() => {
          router.push(redirectUrl);
        }, 1500);
      } else {
        console.error('Job acceptance failed:', result);
        toast.error(result.error || 'An unknown error occurred. Please try again.', {
          title: resume ? 'Could Not Open Conversation' : 'Failed to Accept Job',
          duration: 6000
        });
      }
    } catch (error) {
      console.error('Error accepting job:', error);
      toast.error(resume ? 'Could not open the conversation. Please check your connection and try again.' : 'Failed to accept job. Please check your connection and try again.', {
        title: 'Error',
        duration: 5000
      });
    } finally {
      setAccepting(null);
    }
  };

  const openAcceptanceModal = (jobId: string, title: string) => {
    setAcceptanceModal({ jobId, title });
  };

  const withdrawFromJob = async (jobId: string) => {
    setWithdrawing(jobId);
    try {
      const response = await fetch(`/api/jobs/${jobId}/withdraw`, {
        method: 'POST',
      });
      const result = await response.json();

      if (response.ok) {
        toast.success('You have withdrawn from this job. Your pending lead slot was freed.', {
          title: 'Withdrawn Successfully',
          duration: 5000,
        });
        fetchJobs();
      } else {
        toast.error(result.error || 'Failed to withdraw from job', {
          title: 'Withdraw Failed',
          duration: 6000,
        });
      }
    } catch (error) {
      console.error('Error withdrawing from job:', error);
      toast.error('Failed to withdraw from job. Please try again.', {
        title: 'Error',
        duration: 5000,
      });
    } finally {
      setWithdrawing(null);
    }
  };

  const toggleJobDetails = (jobId: string) => {
    setExpandedJob(expandedJob === jobId ? null : jobId);
  };

  if (!isSignedIn || !user) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-rose-50 via-orange-50 to-amber-50 flex items-center justify-center">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 max-w-md w-full">
          <h1 className="text-2xl font-bold text-center mb-4">Access Restricted</h1>
          <p className="text-center mb-6">You need to sign in as a contractor to view jobs.</p>
          <div className="text-center">
            <Link href="/sign-in" className="bg-brand text-white px-6 py-3 rounded-lg font-semibold">
              Sign In
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const activeFilterCount = Object.values(filters).filter(
    (value) => value !== undefined && value !== ''
  ).length;

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-6xl mx-auto px-4 pt-5 sm:pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
        <div className="mb-5">
          <h1 className="text-2xl sm:text-3xl font-bold text-brand mb-2 tracking-tight">
            Available Jobs
          </h1>
          <p className="text-sm sm:text-base text-gray-600">
            Welcome {user.name}! Browse home improvement projects in your area
          </p>

          {/* Unlimited test-contractor access is silently active – no badge shown */}
          
          {message && (
            <div className={`mt-4 p-4 rounded-lg border ${
              message.includes('Subscribe') || message.includes('No jobs')
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-green-50 border-green-200 text-green-800'
            }`}>
              <p className="font-medium">{message}</p>
              {message.includes('Subscribe') && (
                <div className="mt-2">
                  <Link 
                    href="/contractor/subscriptions" 
                    className="inline-flex items-center px-4 py-2 bg-brand text-white rounded-lg hover:bg-brand-dark transition-colors"
                  >
                    View Subscriptions →
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Performance Metrics */}
        {user?.id && (
          <div className="mb-5">
            <ContractorMetricsCard contractorId={user.id} />
          </div>
        )}

        {/* Email Notifications Nudge — shown when job email alerts are off */}
        {showEmailNudge && (
          <div className="mb-4 bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 rounded-xl p-4 flex items-center justify-between gap-3 shadow-sm">
            <div className="flex items-center gap-3 min-w-0">
              <span className="text-2xl flex-shrink-0">📧</span>
              <div className="min-w-0">
                <p className="font-bold text-amber-900 text-sm">Don't miss a job — turn on email alerts</p>
                <p className="text-amber-700 text-xs mt-0.5">Get notified by email every time a matching job is posted.</p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <a
                href="/contractor/settings"
                className="bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold px-4 py-2 rounded-lg transition-colors whitespace-nowrap"
              >
                Turn On
              </a>
              <button
                onClick={() => { setShowEmailNudge(false); sessionStorage.setItem('emailNudgeDismissed', '1'); }}
                className="text-amber-400 hover:text-amber-600 text-xl leading-none font-bold px-1"
                aria-label="Dismiss"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {/* New Job Alert Banner */}
        {newJobAlert && (
          <div className="mb-5 bg-brand text-white rounded-xl p-4 sm:p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-2xl">🔥</span>
                  <h3 className="text-xl font-black">New Renovation Lead Near You!</h3>
                </div>
                <div className="space-y-1 text-sm sm:text-base">
                  <p className="font-semibold">{newJobAlert.location} – {newJobAlert.category} – {newJobAlert.budget}</p>
                  <p className="opacity-90">{newJobAlert.title}</p>
                </div>
                <button
                  onClick={() => {
                    if (socialModesEnabled && viewMode !== "professional") {
                      reviewJob(newJobAlert.id);
                      setNewJobAlert(null);
                      return;
                    }
                    const element = document.getElementById(`job-${newJobAlert.id}`);
                    element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    setNewJobAlert(null);
                  }}
                  className="mt-4 bg-white text-orange-600 font-bold py-2 px-6 rounded-lg hover:bg-orange-50 transition"
                >
                  View Job →
                </button>
              </div>
              <button
                onClick={() => setNewJobAlert(null)}
                className="text-white hover:text-orange-100 text-2xl font-bold"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {/* Quick Hot Leads Filters */}
        <div className="mb-5 bg-white rounded-xl shadow-sm border border-gray-200 p-3 sm:p-4">
          <div className="flex flex-wrap gap-2.5">
            <button
              onClick={() => {
                const newFilters = { ...filters };
                delete newFilters.urgency;
                delete newFilters.sortBy;
                setFilters(newFilters);
              }}
              className={`px-4 py-2.5 rounded-lg text-sm font-semibold transition-all ${
                !filters.urgency && !filters.sortBy
                  ? 'bg-brand text-white shadow-lg'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              All Jobs
            </button>
            <button
              onClick={() => {
                const newFilters = { ...filters };
                newFilters.urgency = 'hot';
                delete newFilters.sortBy;
                setFilters(newFilters);
              }}
              className={`px-4 py-2.5 rounded-lg text-sm font-semibold transition-all flex items-center gap-2 ${
                filters.urgency === 'hot'
                  ? 'bg-brand text-white shadow-lg'
                  : 'bg-orange-50 text-orange-700 hover:bg-orange-100 border-2 border-orange-200'
              }`}
            >
              <span>🔥</span> Hot Leads
            </button>
            <button
              onClick={() => {
                const newFilters = { ...filters };
                delete newFilters.urgency;
                newFilters.sortBy = 'newest';
                setFilters(newFilters);
              }}
              className={`px-5 py-2.5 rounded-lg font-semibold transition-all ${
                filters.sortBy === 'newest'
                  ? 'bg-gradient-to-r from-blue-600 to-cyan-600 text-white shadow-lg'
                  : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border-2 border-blue-200'
              }`}
            >
              ✨ Newest Jobs
            </button>
            <button
              onClick={() => {
                const newFilters = { ...filters };
                delete newFilters.urgency;
                newFilters.sortBy = 'budget-high';
                setFilters(newFilters);
              }}
              className={`px-5 py-2.5 rounded-lg font-semibold transition-all ${
                filters.sortBy === 'budget-high'
                  ? 'bg-gradient-to-r from-green-600 to-emerald-600 text-white shadow-lg'
                  : 'bg-green-50 text-green-700 hover:bg-green-100 border-2 border-green-200'
              }`}
            >
              💰 Highest Value
            </button>
          </div>
        </div>

        {/* Filter Section */}
        <div className="mb-6 bg-white rounded-xl shadow-sm border border-gray-200">
          <div className="p-4 border-b border-gray-200">
            <button 
              onClick={() => setShowFilters(!showFilters)}
              className="flex items-center justify-between w-full text-left"
            >
              <h3 className="text-lg font-semibold text-gray-900">
                Filters {activeFilterCount > 0 && <span className="text-sm text-rose-700">({activeFilterCount} active)</span>}
              </h3>
              <span className={`transform transition-transform ${showFilters ? 'rotate-180' : ''}`}>
                ⌄
              </span>
            </button>
          </div>
          
          {showFilters && (
            <div className="p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 md:gap-4 mb-4">
                {/* Search */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Search
                  </label>
                  <input
                    type="text"
                    placeholder="Search jobs..."
                    value={filters.search || ''}
                    onChange={(e) => handleFilterChange({ search: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                  />
                </div>

                {/* Category */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Category
                  </label>
                  <select
                    value={filters.category || ''}
                    onChange={(e) => handleFilterChange({ category: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                  >
                    <option value="">All categories</option>
                    {SIMPLE_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Min Budget */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Min Budget
                  </label>
                  <input
                    type="number"
                    placeholder="$0"
                    value={filters.minBudget || ''}
                    onChange={(e) => {
                      const value = e.target.value;
                      handleFilterChange({ 
                        minBudget: value ? parseInt(value) : undefined 
                      });
                    }}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                  />
                </div>

                {/* Location */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Location
                  </label>
                  <input
                    type="text"
                    placeholder="City or ZIP"
                    value={filters.location || ''}
                    onChange={(e) => handleFilterChange({ location: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                  />
                </div>

                {/* Max Budget */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Max Budget
                  </label>
                  <input
                    type="number"
                    placeholder="$50,000"
                    value={filters.maxBudget || ''}
                    onChange={(e) => {
                      const value = e.target.value;
                      handleFilterChange({ 
                        maxBudget: value ? parseInt(value) : undefined 
                      });
                    }}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                  />
                </div>

                {/* Sort By */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Sort By
                  </label>
                  <select
                    value={filters.sortBy || ''}
                    onChange={(e) => handleFilterChange({ sortBy: e.target.value as 'newest' | 'budget-high' | 'budget-low' || undefined })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                  >
                    <option value="">Default</option>
                    <option value="newest">Newest First</option>
                    <option value="budget-high">Highest Budget</option>
                    <option value="budget-low">Lowest Budget</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <button
                  onClick={clearFilters}
                  className="w-full sm:w-auto px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg font-medium transition-colors"
                >
                  Clear Filters
                </button>
                <div className="text-sm text-gray-600 flex items-center sm:justify-end">
                  {loading
                    ? 'Loading jobs...'
                    : loadError
                    ? 'Job count unavailable'
                    : filteredJobs.length === jobs.length
                    ? `${filteredJobs.length} visible jobs`
                    : `Showing ${filteredJobs.length} of ${jobs.length} visible jobs`}
                </div>
              </div>
            </div>
          )}
        </div>

        {socialModesEnabled && (
          <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Job board view">
            {([
              ["social", "Social Feed"],
              ["swipe", "Swipe Mode"],
              ["professional", "Professional Mode"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={viewMode === value}
                onClick={() => chooseViewMode(value)}
                className={`min-h-11 rounded-full px-4 text-sm font-bold ${viewMode === value ? "bg-brand text-white" : "border border-rose-100 bg-white text-slate-700 hover:bg-rose-50"}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {loading ? (
          <LoadingState
            title="Loading available jobs"
            subtitle="Finding projects that match your categories"
          />
        ) : loadError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-center">
            <h3 className="text-xl font-semibold text-red-900 mb-2">Unable to load jobs</h3>
            <p className="text-red-800 mb-4">{loadError}</p>
            <button
              onClick={fetchJobs}
              className="bg-brand hover:bg-brand-dark text-white px-6 py-3 rounded-lg font-semibold"
            >
              Try again
            </button>
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="text-center py-16 px-4">
            {jobs.length === 0 ? (
              <>
                <div className="w-20 h-20 mx-auto mb-5 rounded-2xl bg-gradient-to-br from-rose-50 to-orange-50 border border-rose-100 flex items-center justify-center">
                  <svg className="w-10 h-10 text-rose-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                </div>
                <h3 className="text-xl font-semibold text-gray-800 mb-2">No jobs are available right now</h3>
                <p className="text-gray-500 text-sm max-w-xs mx-auto mb-5 leading-relaxed">
                  There are no projects visible to your account right now. Check back later or review your subscribed categories.
                </p>
                <Link href="/contractor/subscriptions" className="inline-block bg-brand text-white text-sm font-semibold px-6 py-2.5 rounded-lg shadow hover:shadow-md transition-all">
                  Review My Categories
                </Link>
              </>
            ) : (
              <>
                <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-gray-100 flex items-center justify-center">
                  <svg className="w-8 h-8 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
                  </svg>
                </div>
                <h3 className="text-xl font-semibold text-gray-700 mb-2">No jobs match your filters</h3>
                <p className="text-gray-500 text-sm mb-5">Try adjusting your filters to see more available projects.</p>
                <button
                  onClick={clearFilters}
                  className="bg-brand hover:bg-brand-dark text-white px-6 py-3 rounded-lg font-semibold text-sm transition-all shadow-md"
                >
                  Clear All Filters
                </button>
              </>
            )}
          </div>
        ) : socialModesEnabled && viewMode !== "professional" ? (
          <JobDiscoveryViews jobs={filteredJobs} mode={viewMode} onPursue={reviewJob} promotion={promotion ? { ...promotion, context: adContext } : null} />
        ) : (
          <div className="grid gap-6">
            {filteredJobs.map((job, index) => {
              const _hasAccess = canAcceptJob(user?.email, job.hasAccess === true);
              const _displayCategory = job.simpleCategory || job.category;
              // For non-subscribers, only show city-level location
              const _displayLocation = _hasAccess
                ? (job.location || job.zipCode)
                : (job.location || job.zipCode || '').split(',')[0].trim() || job.zipCode || 'Location hidden';
              return (
              <Fragment key={job.id}>
              <div 
                id={`job-${job.id}`}
                className={`w-full max-w-full min-w-0 bg-white rounded-xl p-4 md:p-6 shadow-sm border border-gray-200 transition-shadow duration-200 hover:shadow-md ${highlightedJobId === job.id ? 'ring-2 ring-brand ring-offset-2' : ''}`}
              >
                <div className="flex flex-col sm:flex-row sm:justify-between items-start gap-3 mb-3">
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base md:text-xl font-bold text-gray-900 mb-1.5 break-words">{job.title}</h3>
                    <div className="flex items-center space-x-4 text-sm text-gray-600 flex-wrap gap-2 mb-2">
                      <span className="whitespace-nowrap">📍 {_displayLocation}{!_hasAccess && ' (area only)'}</span>
                      <span className="whitespace-nowrap">💰 {job.budget}</span>
                      <span className="bg-brand/10 text-brand px-2 py-1 rounded whitespace-nowrap">{_displayCategory}</span>
                      {!_hasAccess && (
                        <span className="bg-gray-900 text-white px-2 py-1 rounded text-xs font-semibold whitespace-nowrap">Locked</span>
                      )}
                      {/* Match type badge */}
                      {job._matchType === 'exact' && (
                        <span className="bg-green-100 text-green-800 px-2 py-1 rounded text-xs font-semibold whitespace-nowrap">⭐ Best Match</span>
                      )}
                      {job._matchType === 'partial' && (
                        <span className="bg-blue-100 text-blue-800 px-2 py-1 rounded text-xs font-semibold whitespace-nowrap">🔗 Related Job</span>
                      )}
                      {job._matchType === 'fallback' && (
                        <span className="bg-amber-100 text-amber-800 px-2 py-1 rounded text-xs font-semibold whitespace-nowrap">✨ New Opportunity</span>
                      )}
                      {/* Contractor Interest Counter */}
                      {job._count?.applications > 0 && (
                        <span className="bg-blue-100 text-blue-800 px-2 py-1 rounded whitespace-nowrap font-semibold flex items-center gap-1">
                          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                            <path d="M9 6a3 3 0 11-6 0 3 3 0 016 0zM17 6a3 3 0 11-6 0 3 3 0 016 0zM12.93 17c.046-.327.07-.66.07-1a6.97 6.97 0 00-1.5-4.33A5 5 0 0119 16v1h-6.07zM6 11a5 5 0 015 5v1H1v-1a5 5 0 015-5z" />
                          </svg>
                          {job._count.applications} contractor{job._count.applications !== 1 ? 's' : ''} interested
                        </span>
                      )}
                    </div>
                    {/* Urgency Badge */}
                    <UrgencyBadge createdAt={job.createdAt} />
                    {/* Claimed Badge */}
                    {job.claimed && job.claimedBy && (
                      <div className="mt-2 flex items-center gap-2 text-sm">
                        <span className="bg-orange-100 text-orange-800 px-3 py-1 rounded-full font-medium flex items-center gap-1">
                          🔥 Claimed
                          {job.claimedAt && (
                            <span className="text-xs opacity-75">
                              {new Date(job.createdAt).getTime() - new Date(job.claimedAt).getTime() < 3600000 
                                ? 'recently' 
                                : formatDistanceToNow(new Date(job.claimedAt), { addSuffix: true })}
                            </span>
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                  <span className={`flex-shrink-0 self-start max-w-full px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${
                    job.status === 'open' ? 'bg-green-100 text-green-800' : 
                    job.status === 'claimed' ? 'bg-orange-100 text-orange-800' :
                    'bg-gray-100 text-gray-800'
                  }`}>
                    {job.status.charAt(0).toUpperCase() + job.status.slice(1)}
                  </span>
                </div>
                
                {_hasAccess ? (
                  <p className="text-gray-700 mb-4">
                    {expandedJob === job.id 
                      ? job.description 
                      : job.description?.length > 120 
                        ? job.description.substring(0, 120) + '...' 
                        : job.description
                    }
                  </p>
                ) : (
                  <div className="mb-4 relative rounded-xl overflow-hidden">
                    <p className="text-gray-700 blur-sm select-none pointer-events-none leading-relaxed">
                      {job.description?.substring(0, 150) || 'Subscribe to see the full project description and contact details.'}
                    </p>
                    <div className="absolute inset-0 flex items-center justify-center bg-white/60 backdrop-blur-[1px]">
                      <Link href="/contractor/subscriptions"
                        className="bg-brand text-white text-xs font-bold px-4 py-2 rounded-full shadow-lg hover:shadow-xl transition-all">
                        Subscribe to {_displayCategory} to unlock
                      </Link>
                    </div>
                  </div>
                )}

                {/* Expanded Details */}
                {_hasAccess && expandedJob === job.id && (
                  <div className="mt-4 p-4 bg-gray-50 rounded-lg">
                    <h4 className="font-semibold text-gray-800 mb-2">Project Details</h4>
                    <div className="grid md:grid-cols-2 gap-4 text-sm">
                      <div>
                        <span className="font-medium">Budget:</span> {job.budget}
                      </div>
                      <div>
                        <span className="font-medium">Location:</span> {_hasAccess ? (job.location || job.zipCode) : _displayLocation + ' (area only)'}
                      </div>
                      <div>
                        <span className="font-medium">Category:</span> {_displayCategory}
                      </div>
                      <div>
                        <span className="font-medium">Status:</span> {job.status}
                      </div>
                    </div>
                    <div className="mt-3">
                      <span className="font-medium">Photos:</span>
                      <JobPhotoGallery photos={job.photos} title={job.title} className="mt-2" />
                    </div>
                  </div>
                )}

                <div className="flex justify-between items-center mt-3 flex-wrap gap-2">
                  <span className="text-xs text-gray-500">
                    Posted {formatDistanceToNow(new Date(job.createdAt), { addSuffix: true })}
                  </span>
                  <div className="flex gap-2 flex-wrap">
                    {_hasAccess ? (
                      <button
                        onClick={() => toggleJobDetails(job.id)}
                        className="bg-gray-100 hover:bg-gray-200 text-gray-800 px-3 py-2 rounded-lg text-sm font-medium transition-colors"
                      >
                        {expandedJob === job.id ? 'Hide Details' : 'View Job'}
                      </button>
                    ) : (
                      <Link
                        href="/contractor/subscriptions"
                        className="bg-gray-100 hover:bg-gray-200 text-gray-800 px-3 py-2 rounded-lg text-sm font-medium transition-colors"
                      >
                        Upgrade to Unlock
                      </Link>
                    )}
                    {['open', 'reviewing', 'claimed'].includes(job.status) && (() => {
                      // Access already computed per card above as _hasAccess
                      return _hasAccess ? (
                        job.acceptedByCurrentContractor ? (
                          <>
                            <button
                              onClick={() => acceptJob(job.id, undefined, true)}
                              disabled={accepting === job.id || withdrawing === job.id}
                              className="bg-brand hover:bg-brand-dark text-white px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50 transition-colors"
                            >
                              {accepting === job.id ? 'Opening...' : 'Open Conversation'}
                            </button>
                            <button
                              onClick={() => withdrawFromJob(job.id)}
                              disabled={withdrawing === job.id || accepting === job.id}
                              className="bg-gray-200 hover:bg-gray-300 text-gray-800 px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50 transition-colors"
                            >
                              {withdrawing === job.id ? 'Withdrawing...' : 'Withdraw From Job'}
                            </button>
                          </>
                        ) : (
                          <button
                            onClick={() => openAcceptanceModal(job.id, job.title)}
                            disabled={accepting === job.id}
                            className="bg-brand hover:bg-brand-dark text-white px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50 transition-colors"
                          >
                            {accepting === job.id ? 'Accepting...' : 'Accept Job'}
                          </button>
                        )
                      ) : (
                        <div className="flex flex-col items-end gap-1">
                          {creditUnlockEnabled && (
                            <button
                              onClick={() => unlockLead(job.id)}
                              disabled={unlocking === job.id}
                              className="bg-brand hover:bg-brand-dark text-white px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50 transition-colors"
                            >
                              {unlocking === job.id ? "Checking credits..." : "Unlock with credits"}
                            </button>
                          )}
                          <Link 
                            href="/contractor/subscriptions"
                            className="text-xs text-rose-600 hover:text-rose-800 underline"
                          >
                            Subscribe to {_displayCategory}
                          </Link>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
              {promotion && (index + 1) % promotion.frequency === 0 && index < filteredJobs.length - 1 &&
                <MarketingAdCard key={`${promotion.ad.id}-${index}`} ad={promotion.ad} context={adContext} />}
              </Fragment>
              );
            })}
          </div>
        )}
      </div>

      {/* Acceptance Modal */}
      {acceptanceModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 overflow-y-auto">
          <div className="min-h-full flex items-center justify-center p-4 pt-8 pb-[calc(2rem+env(safe-area-inset-bottom,0px))]">
            <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6">
            <h3 className="text-xl font-bold text-gray-900 mb-4">
              Accept Job: {acceptanceModal.title}
            </h3>
            
            <form onSubmit={async (e) => {
              e.preventDefault();
              const formData = new FormData(e.target as HTMLFormElement);
              await acceptJob(acceptanceModal.jobId, {
                message: formData.get('message') as string
              });
            }}>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Message to Homeowner (Optional)
                  </label>
                  <textarea
                    name="message"
                    rows={3}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-rose-500 focus:border-rose-500"
                    placeholder="I'm interested in this project and would like to provide you with a quote. Let's discuss the details!"
                  />
                </div>

                <div className="bg-rose-50 border border-rose-200 rounded-lg p-4">
                  <h4 className="font-semibold text-rose-900 mb-2">What happens next?</h4>
                  <ul className="text-sm text-rose-800 space-y-1">
                    <li>• You'll be added to this job (max 3 contractors)</li>
                    <li>• A conversation will start with the homeowner</li>
                    <li>• You can send quotes and discuss details through messages</li>
                    <li>• <strong>📞 Homeowner's phone number will be revealed after acceptance</strong></li>
                    <li>• The homeowner will choose their preferred contractor</li>
                  </ul>
                </div>
              </div>

              <div className="flex gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => setAcceptanceModal(null)}
                  className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-800 py-2 px-4 rounded-lg font-medium transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={accepting === acceptanceModal.jobId}
                  className="flex-1 bg-brand hover:bg-brand-dark text-white py-2 px-4 rounded-lg font-semibold disabled:opacity-50 transition-colors"
                >
                  {accepting === acceptanceModal.jobId ? 'Accepting...' : 'Accept Job'}
                </button>
              </div>
            </form>
          </div>
          </div>
        </div>
      )}

      {/* Onboarding Popup for New Contractors */}
      <ContractorOnboardingPopup 
        isOpen={showOnboardingPopup}
        onClose={() => setShowOnboardingPopup(false)}
        contractorName={user?.name}
      />


    </div>
  );
}

export default function ContractorJobsPage() {
  return (
    <Suspense fallback={null}>
      <ContractorJobsContent />
    </Suspense>
  );
}
