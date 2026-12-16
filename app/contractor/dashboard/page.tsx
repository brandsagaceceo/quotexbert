// LIVE PRODUCTION ROUTE — /contractor/dashboard
// Contractor dashboard: overview, metrics, quick links.
"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import { useRouter } from "next/navigation";
import Link from "next/link";
import LoadingState from "@/components/ui/LoadingState";
import { ContractorMetricsCard } from "@/components/ContractorMetricsCard";
import { ContractorOnboardingChecklist } from "@/components/ContractorOnboardingChecklist";
import AutoPilotDashboardControl from "@/components/contractor/AutoPilotDashboardControl";
import PendingEstimateApprovals from "@/components/contractor/PendingEstimateApprovals";
import QuoteFollowUpQueue from "@/components/contractor/QuoteFollowUpQueue";
import UnreadProjectConversations from "@/components/contractor/UnreadProjectConversations";
import { formatDistanceToNow } from "date-fns";
import { calculateUrgency } from "@/lib/urgency";
import { countUnreadMessages } from "@/lib/homeowner-dashboard";
import {
  Bell,
  Briefcase,
  MapPin,
  FileText,
  CreditCard,
  Settings,
  TrendingUp,
  MessageSquare,
  Calendar,
  CheckCircle,
  Users,
  Receipt,
} from "lucide-react";

const TRUST_MESSAGES = [
  "✨ New jobs posted daily in your area",
  "⚡ Be first to respond — fast replies win more jobs",
  "🎯 No bidding wars — direct access to homeowners",
];

export default function ContractorDashboard() {
  const { authUser, isSignedIn, authLoading } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [contractorProfile, setContractorProfile] = useState<any>(null);
  const [recentJobs, setRecentJobs] = useState<any[]>([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [jobsError, setJobsError] = useState("");
  const [jobsAuthError, setJobsAuthError] = useState(false);
  const jobsRequestId = useRef(0);
  const [unreadMessages, setUnreadMessages] = useState<number | null>(null);
  const [unreadError, setUnreadError] = useState("");
  const [pendingQuotes, setPendingQuotes] = useState(0);
  const [bannerIndex, setBannerIndex] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    if (!isSignedIn) {
      router.push("/sign-in");
      return;
    }

    if (authUser?.role !== "contractor") {
      router.push("/");
      return;
    }

    void Promise.all([fetchDashboardData(), fetchRecentJobs()]).then(() => setLoading(false));
    if (authUser) void fetchUnreadMessages(authUser.id);
    return () => {
      jobsRequestId.current++;
    };
  }, [authUser, isSignedIn, authLoading]);

  // Rotate trust banner every 4 seconds
  useEffect(() => {
    const timer = setInterval(() => {
      setBannerIndex((i) => (i + 1) % TRUST_MESSAGES.length);
    }, 4000);
    return () => clearInterval(timer);
  }, []);

  const fetchDashboardData = async () => {
    try {
      // Fetch contractor profile
      const profileRes = await fetch(`/api/contractors/${authUser?.id}`);
      const profileData = await profileRes.json();

      if (profileData.success) {
        setContractorProfile(profileData.contractor);
      }

      setPendingQuotes(0);
    } catch (error) {
      console.error("Error fetching dashboard data:", error);
    }
  };

  const fetchRecentJobs = async () => {
    const requestId = ++jobsRequestId.current;
    setJobsLoading(true);
    setJobsError("");
    setJobsAuthError(false);
    let message = "We couldn't load jobs. Please try again.";
    let authError = false;
    try {
      const response = await fetch(`/api/jobs?contractorId=${encodeURIComponent(authUser?.id || "")}`);
      if (!response.ok) {
        if (response.status === 401) {
          message = "Your session may have expired. Please sign in again.";
          authError = true;
        } else if (response.status === 403) {
          message = "This account can't access contractor jobs. Please check your account and try again.";
        }
        throw new Error(`Jobs request failed (HTTP ${response.status})`);
      }
      const data = await response.json();
      if (!data || !Array.isArray(data.jobs)) throw new Error("Invalid jobs response");
      if (requestId !== jobsRequestId.current) return;
      setRecentJobs(data.jobs.slice(0, 5));
      if (typeof window !== "undefined" && data.jobs.some(
        (job: { acceptedByCurrentContractor?: boolean }) =>
          job.acceptedByCurrentContractor === true,
      )) {
        try {
          localStorage.setItem("checklist_accepted_job", "1");
        } catch (error) {
          console.error("Error updating contractor checklist:", error);
        }
      }
    } catch (error) {
      if (requestId !== jobsRequestId.current) return;
      console.error("Error fetching dashboard jobs:", error);
      setRecentJobs([]);
      setJobsError(message);
      setJobsAuthError(authError);
    } finally {
      if (requestId === jobsRequestId.current) setJobsLoading(false);
    }
  };

  const fetchUnreadMessages = async (userId: string) => {
    setUnreadError("");
    try {
      const response = await fetch(
        `/api/threads?userId=${encodeURIComponent(userId)}`,
      );
      if (!response.ok) throw new Error("Could not load unread messages.");
      const data = await response.json();
      if (!Array.isArray(data.threads))
        throw new Error("Invalid inbox response.");
      const count = countUnreadMessages(data.threads);
      setUnreadMessages(count);
      if (count > 0) localStorage.setItem("checklist_sent_message", "1");
    } catch (error) {
      console.error("Error fetching unread messages:", error);
      setUnreadMessages(null);
      setUnreadError("Could not load unread messages. Please try again.");
    }
  };

  if (loading) {
    return <LoadingState />;
  }

  const quickActions = [
    {
      label: "Calendar & Appointments",
      href: "/contractor/appointments",
      icon: Calendar,
      color: "bg-slate-700 hover:bg-slate-800",
      description: "View and manage job appointments",
    },
    {
      label: "CRM & Customer Management",
      href: "/contractor/customers",
      icon: Users,
      color: "bg-slate-700 hover:bg-slate-800",
      description: "Manage private contacts and follow-ups",
    },
    {
      label: "Browse Jobs",
      href: "/contractor/jobs",
      icon: Briefcase,
      color: "bg-brand hover:bg-brand-dark",
      description: "Find new renovation projects",
    },
    {
      label: "Active Projects",
      href: "/profile?tab=accepted-jobs",
      icon: CheckCircle,
      color: "bg-emerald-600 hover:bg-emerald-700",
      description: "View accepted jobs and active projects",
    },
    {
      label: "Quotes",
      href: "/contractor/quotes",
      icon: FileText,
      color: "bg-slate-700 hover:bg-slate-800",
      description: "Review and manage contractor quotes",
    },
    {
      label: "Job Finances & Receipts",
      href: "/profile?tab=accepted-jobs",
      icon: Receipt,
      color: "bg-slate-700 hover:bg-slate-800",
      description: "Open an accepted job for manual actuals, receipts and per-job profit estimates",
    },
    {
      label: "Demand Heat Map",
      href: "/contractor/leads-map",
      icon: MapPin,
      color: "bg-slate-700 hover:bg-slate-800",
      description: "See where jobs are concentrated",
    },
    {
      label: "Estimate for Customer",
      href: "/",
      icon: FileText,
      color: "bg-teal-600 hover:bg-teal-700",
      description: "Generate an AI estimate to share",
    },
    {
      label: "Messages",
      href: "/messages",
      icon: MessageSquare,
      color: "bg-slate-700 hover:bg-slate-800",
      description: "Chat with homeowners",
      badge:
        unreadMessages !== null && unreadMessages > 0
          ? unreadMessages
          : undefined,
    },
    {
      label: "My Performance",
      href: "/contractor/profile",
      icon: TrendingUp,
      color: "bg-amber-600 hover:bg-amber-700",
      description: "View metrics & reviews",
    },
    {
      label: "Subscription",
      href: "/contractor/subscriptions",
      icon: CreditCard,
      color: "bg-slate-700 hover:bg-slate-800",
      description: "Manage your plan",
    },
    {
      label: "Credit Balances",
      href: "/contractor/subscriptions?tab=credits",
      icon: CreditCard,
      color: "bg-slate-700 hover:bg-slate-800",
      description: "View separate lead and AI balances and current purchasing status",
    },
  ];

  return (
    <div className="min-h-screen bg-gray-50 pt-5 sm:pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="mb-5">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 tracking-tight">
            Contractor Virtual Office
          </h1>
          <p className="mt-1 text-sm sm:text-base text-gray-600">
            Welcome back, {contractorProfile?.companyName || authUser?.name || "Contractor"}.
            Manage your customers, schedule, projects, quotes and job finances here.
          </p>
        </div>

        <AutoPilotDashboardControl />
        <PendingEstimateApprovals />
        {authUser?.id && <QuoteFollowUpQueue key={authUser.id} />}
        {authUser?.id && <UnreadProjectConversations key={authUser.id} userId={authUser.id} />}

        {unreadError && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          >
            {unreadError}{" "}
            <button
              type="button"
              className="font-semibold underline"
              onClick={() => {
                if (authUser) void fetchUnreadMessages(authUser.id);
              }}
            >
              Retry
            </button>
          </div>
        )}

        {/* Trust / Motivation Banner */}
        <div className="mb-5 bg-gradient-to-r from-rose-50 to-orange-50 border border-rose-100 rounded-xl px-4 py-2.5 text-center select-none">
          <p className="text-sm font-medium text-rose-800">
            {TRUST_MESSAGES[bannerIndex]}
          </p>
        </div>

        {/* Verification Banner */}
        {contractorProfile && !contractorProfile.verified && (
          <div className="mb-6 bg-yellow-50 border border-yellow-200 rounded-lg p-4">
            <div className="flex items-start">
              <div className="flex-shrink-0">
                <svg
                  className="h-5 w-5 text-yellow-400"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fillRule="evenodd"
                    d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                    clipRule="evenodd"
                  />
                </svg>
              </div>
              <div className="ml-3">
                <h3 className="text-sm font-medium text-yellow-800">
                  Verification Pending
                </h3>
                <p className="mt-1 text-sm text-yellow-700">
                  Complete your profile and submit for verification to access
                  more features and build trust with clients.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Onboarding Checklist */}
        <ContractorOnboardingChecklist />

        {/* Performance Metrics */}
        {authUser?.id && (
          <div className="mb-6">
            <ContractorMetricsCard contractorId={authUser.id} />
          </div>
        )}

        {/* Quick Actions */}
        <div className="mb-6">
          <h2 className="text-lg font-bold text-gray-900 mb-3">
            Quick Actions
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {quickActions.map((action, index) => {
              const Icon = action.icon;
              return (
                <Link
                  key={index}
                  href={action.href}
                  className={`${action.color} text-white rounded-lg p-4 sm:p-5 shadow-sm transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 relative overflow-hidden`}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <h3 className="text-base font-semibold mb-1">
                        {action.label}
                      </h3>
                      <p className="text-sm opacity-90">{action.description}</p>
                    </div>
                    <Icon className="h-6 w-6 opacity-80" />
                  </div>
                  {action.badge !== undefined && action.badge > 0 && (
                    <span className="absolute top-3 right-3 bg-white text-gray-900 rounded-full h-6 w-6 flex items-center justify-center text-xs font-bold">
                      {action.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </div>

        {/* Recent Jobs */}
        {!jobsLoading && !jobsError && recentJobs.length > 0 && (
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 sm:p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-bold text-gray-900">Recent Jobs</h2>
              <Link
                href="/contractor/jobs"
                className="text-rose-700 hover:text-rose-800 text-sm font-medium"
              >
                View All →
              </Link>
            </div>
            <div className="space-y-3">
              {recentJobs.map((job) => (
                <Link
                  key={job.id}
                  href={
                    job.hasAccess
                      ? `/contractor/jobs?highlight=${job.id}`
                      : "/contractor/subscriptions"
                  }
                  className={`block p-4 border rounded-lg transition-colors ${job.hasAccess ? "border-gray-200 hover:border-rose-400 hover:bg-rose-50" : "border-gray-200 bg-gray-50 hover:border-rose-300"}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        {calculateUrgency(job.createdAt) === "hot" && (
                          <span className="bg-red-100 text-red-700 text-xs font-bold px-2 py-0.5 rounded-full flex-shrink-0">
                            NEW
                          </span>
                        )}
                        <h3 className="font-semibold text-gray-900 truncate">
                          {job.title}
                        </h3>
                        {!job.hasAccess && (
                          <span className="bg-gray-900 text-white text-xs font-bold px-2 py-0.5 rounded-full flex-shrink-0">
                            LOCKED
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 mt-1 text-sm text-gray-500 flex-wrap">
                        <span>
                          📍{" "}
                          {job.city || job.location || "Location not specified"}
                        </span>
                        {job.budget && <span>💰 {job.budget}</span>}
                        {job.simpleCategory && (
                          <span className="bg-rose-50 text-rose-700 px-2 py-0.5 rounded text-xs">
                            {job.simpleCategory}
                          </span>
                        )}
                      </div>
                      {!job.hasAccess && (
                        <p className="mt-2 text-xs text-gray-500">
                          Upgrade this category to unlock full details and claim
                          the lead.
                        </p>
                      )}
                    </div>
                    <div className="text-right flex-shrink-0">
                      <span className="text-xs text-gray-400 block">
                        {formatDistanceToNow(new Date(job.createdAt), {
                          addSuffix: true,
                        })}
                      </span>
                      <span className="text-xs text-rose-600 font-medium mt-1 block">
                        {job.hasAccess ? "View Job →" : "Upgrade →"}
                      </span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Empty State */}
        {jobsLoading && (
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 text-center text-gray-600" role="status">
            Loading jobs...
          </div>
        )}
        {!jobsLoading && jobsError && (
          <div role="alert" className="bg-white rounded-lg shadow-sm border border-red-200 p-6 text-center">
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Jobs are unavailable</h3>
            <p className="text-gray-600 mb-4">{jobsError}</p>
            <button type="button" onClick={() => void fetchRecentJobs()} className="px-5 py-2 bg-brand text-white rounded-lg hover:bg-brand-dark font-semibold">
              Try again
            </button>
            {jobsAuthError && (
              <Link href="/sign-in" className="ml-4 font-semibold text-rose-700 underline">
                Sign in
              </Link>
            )}
          </div>
        )}
        {!jobsLoading && !jobsError && recentJobs.length === 0 && (
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 sm:p-8 text-center">
            <div className="w-16 h-16 bg-rose-50 rounded-full flex items-center justify-center mx-auto mb-4">
              <Briefcase className="h-8 w-8 text-rose-400" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">
              No jobs yet in your area
            </h3>
            <p className="text-gray-500 mb-2">
              We&apos;ll notify you as soon as new jobs are posted nearby.
            </p>
            <p className="text-sm text-gray-400 mb-6">
              New homeowner projects are added daily.
            </p>
            <Link
              href="/contractor/jobs"
              className="inline-flex items-center px-6 py-3 bg-brand text-white rounded-lg hover:bg-brand-dark transition-colors font-semibold"
            >
              <Briefcase className="mr-2 h-5 w-5" />
              Browse All Jobs
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
