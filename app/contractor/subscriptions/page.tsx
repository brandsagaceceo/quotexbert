// PRODUCTION PRICING ROUTE — /contractor/subscriptions (plural)
// This is the LIVE subscription/pricing page. All internal links must point here.
// DO NOT confuse with /contractor/subscription (singular) — that is a deprecated redirect.
"use client";

import { useState, useEffect, useRef, type FormEvent } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import { useToast } from "@/components/ToastProvider";
import { useSearchParams } from "next/navigation";
import { loadStripe } from "@stripe/stripe-js";
import { Elements } from "@stripe/react-stripe-js";
import {
  CATEGORY_GROUPS,
  getCategoryById,
  normalizeCategory,
  SIMPLE_CATEGORIES,
} from "@/lib/categories";
import { getUnifiedCreditBalance } from "@/lib/credit-balance";
import {
  PROPOSED_CONTRACTOR_PLANS,
  PROPOSED_TRIAL,
  PROPOSED_UNIVERSAL_CREDIT_PACKAGES,
  QUOTEXBERT_CREDITS_PER_CAD,
} from "@/lib/proposed-contractor-plans";
import FoundingContractorSection from "@/components/FoundingContractorSection";
import MonthlyCreditAutoTopUp from "@/components/contractor/MonthlyCreditAutoTopUp";
import { FOUNDING_OFFER_ENABLED } from "@/lib/founding-contractor-config";

const stripePromise = loadStripe(
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY!,
);

// Regular (post-promo) monthly price shown alongside the founding $0.99 first-month
// offer. Must match TIER_PRICING in app/api/subscriptions/create-checkout/route.ts.
const TIER_REGULAR_PRICE_LABEL: Record<
  "handyman" | "renovation" | "general",
  string
> = {
  handyman: "$49.00",
  renovation: "$99.00",
  general: "$149.00",
};

interface Subscription {
  id: string;
  category: string;
  status: string;
  monthlyPrice: number;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  nextBillingDate?: string;
  canClaimLeads: boolean;
  leadsThisMonth: number;
  monthlyLeadLimit: number;
  trialEnd?: string;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
}

interface Transaction {
  id: string;
  amount: number;
  status: string;
  category: string;
  description: string;
  createdAt: string;
}

interface CreditWalletSummary {
  balanceCredits: number;
  spendableBalanceCredits?: number;
  universalAiBalanceCredits?: number;
  leadBalanceCredits?: number;
  aiBalanceCredits?: number;
  refundReportingEnabled?: boolean;
  dailySpentCredits?: number;
  monthlySpentCredits?: number;
  dailyCreditLimit?: number;
  monthlyCreditLimit?: number;
  lowBalanceThresholdCredits?: number | null;
  lifetimeSpentCredits?: number;
  purchasedAiBalanceCredits?: number;
  universalAiFallbackEnabled?: boolean;
  creditPurchase?: {
    enabled: boolean;
    packages: { priceCad: number; credits: number }[];
  };
  autoPilotUsage?: {
    responses: number;
    qualificationConversations: number;
    estimatesPrepared: number;
  } | null;
  transactions: {
    id: string;
    kind: string;
    source: string;
    purpose?: string | null;
    creditsDelta: number;
    inputTokens?: number | null;
    outputTokens?: number | null;
    actualCostMicros?: string | null;
    status?: string | null;
    operationType?: string | null;
    note: string | null;
    createdAt: string;
    receiptUrl?: string | null;
    refunded?: boolean;
    refundRequest?: { id: string; status: string } | null;
  }[];
}

function AiCreditPurchase({
  purchase,
}: {
  purchase: CreditWalletSummary["creditPurchase"];
}) {
  const [selectedPrice, setSelectedPrice] = useState<number | null>(null);
  const requestId = useRef<string | null>(null);
  const pendingRequest = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const availablePackages = purchase?.enabled ? purchase.packages : [];

  if (availablePackages.length === 0) return null;

  const selectedPackage = availablePackages.find(
    (creditPackage) => creditPackage.priceCad === selectedPrice,
  );
  const startCheckout = async () => {
    if (!selectedPackage || pendingRequest.current) return;
    if (
      !window.confirm(
        `Continue to secure checkout to pay $${selectedPackage.priceCad} CAD once for ${selectedPackage.credits.toLocaleString("en-CA")} AI credits? These credits are separate from marketplace lead credits.`,
      )
    ) {
      return;
    }

    pendingRequest.current = true;
    const activeRequestId = requestId.current ?? crypto.randomUUID();
    requestId.current = activeRequestId;
    setPending(true);
    setError(null);
    try {
      const response = await fetch(
        "/api/contractor/universal-credit-purchases/checkout",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": activeRequestId,
          },
          body: JSON.stringify({
            priceCad: selectedPackage.priceCad,
            leadCredits: 0,
            aiCredits: selectedPackage.credits,
            consent: true,
          }),
        },
      );
      const result = await response.json();
      if (!response.ok || typeof result.checkoutUrl !== "string") {
        setError(result.error || "Unable to start secure checkout.");
        return;
      }
      window.location.assign(result.checkoutUrl);
    } catch {
      setError("Unable to start secure checkout. Retry safely or contact support.");
    } finally {
      pendingRequest.current = false;
      setPending(false);
    }
  };

  return (
    <div className="mt-5 rounded-lg border border-slate-200 p-3">
      <h4 className="text-sm font-bold text-gray-800">Purchase AI credits</h4>
      <p className="mt-1 text-xs text-gray-600">
        One-time CAD checkout. This allocation is for AI use only and does not
        add marketplace lead credits.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium text-gray-700">
          Package
          <select
            aria-label="AI credit package"
            value={selectedPrice ?? ""}
            disabled={pending}
            onChange={(event) => {
              const nextPrice = Number(event.target.value);
              setSelectedPrice(Number.isSafeInteger(nextPrice) ? nextPrice : null);
              requestId.current = null;
              setError(null);
            }}
            className="mt-1 block rounded border border-gray-300 px-2 py-2 text-sm"
          >
            <option value="">Select a package</option>
            {availablePackages.map((creditPackage) => (
              <option key={creditPackage.priceCad} value={creditPackage.priceCad}>
                ${creditPackage.priceCad} CAD — {creditPackage.credits.toLocaleString("en-CA")} AI credits
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!selectedPackage || pending}
          onClick={() => void startCheckout()}
          className="rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? "Starting checkout..." : "Continue to Stripe"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function LeadCreditProblemReport({
  transactionId,
  walletType,
  refunded,
  request,
}: {
  transactionId: string;
  walletType: "lead" | "universal";
  refunded?: boolean;
  request?: { id: string; status: string } | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestStatus, setRequestStatus] = useState(request?.status ?? null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/contractor/lead-credit-refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(walletType === "lead"
            ? { leadCreditTransactionId: transactionId }
            : { universalCreditTransactionId: transactionId }),
          reason,
          evidence,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "Unable to submit this report.");
        return;
      }
      setRequestStatus(data.request.status);
      setExpanded(false);
    } catch {
      setError("Unable to submit this report. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (requestStatus) {
    return (
      <span className="mt-1 block text-xs font-medium capitalize text-slate-600">
        Refund review: {requestStatus}
      </span>
    );
  }
  if (refunded) {
    return (
      <span className="mt-1 block text-xs text-slate-500">
        Credits restored
      </span>
    );
  }

  return (
    <div className="mt-2">
      {!expanded ? (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="text-xs font-semibold text-brand underline"
        >
          Report a problem
        </button>
      ) : (
        <form
          onSubmit={submit}
          className="mt-2 space-y-2 rounded-lg bg-slate-50 p-3"
        >
          <label className="block text-xs font-medium text-slate-700">
            Reason
            <input
              required
              minLength={3}
              maxLength={80}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm"
            />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Evidence details
            <textarea
              required
              minLength={20}
              maxLength={2000}
              value={evidence}
              onChange={(event) => setEvidence(event.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm"
              rows={3}
            />
          </label>
          {error && (
            <p role="alert" className="text-xs text-red-700">
              {error}
            </p>
          )}
          <p className="text-xs text-slate-600">
            An administrator reviews reports. Credits are not automatically
            refunded.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="rounded border border-slate-300 px-3 py-1 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded bg-brand px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
            >
              {submitting ? "Submitting..." : "Submit for review"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function formatCreditAmount(amount: number): string {
  return new Intl.NumberFormat("en-CA").format(amount);
}

export default function SubscriptionsPage() {
  const { authUser, authLoading } = useAuth();
  const { error: toastError } = useToast();
  const searchParams = useSearchParams();
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    "subscriptions" | "billing" | "credits"
  >("subscriptions");
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null);
  const [showSuccessMessage, setShowSuccessMessage] = useState(false);
  const [showCancelMessage, setShowCancelMessage] = useState(false);
  const [activatingCategories, setActivatingCategories] = useState(false);
  const [activationTimedOut, setActivationTimedOut] = useState(false);
  const [successFoundingOffer, setSuccessFoundingOffer] = useState(false);
  const [successTier, setSuccessTier] = useState<
    "handyman" | "renovation" | "general" | null
  >(null);
  const [creditWallets, setCreditWallets] = useState<{
    lead: CreditWalletSummary | null;
    ai: CreditWalletSummary | null;
    universal: CreditWalletSummary | null;
  }>({ lead: null, ai: null, universal: null });
  const unifiedCreditBalance = getUnifiedCreditBalance({
    lead: creditWallets.lead?.balanceCredits ?? null,
    ai: creditWallets.ai?.balanceCredits ?? null,
    universal: creditWallets.universal?.balanceCredits ?? null,
  });
  const [creditErrors, setCreditErrors] = useState<{
    lead: string | null;
    ai: string | null;
    universal: string | null;
  }>({ lead: null, ai: null, universal: null });
  const [creditLoading, setCreditLoading] = useState(false);

  // Filter states
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [priceFilter, setPriceFilter] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [categoryGroupFilter, setCategoryGroupFilter] = useState<string>("all");

  // Selected plan for visual highlight before checkout
  const [selectedPlan, setSelectedPlan] = useState<
    "handyman" | "renovation" | "general" | null
  >(null);

  // Category picker modal state
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [pendingTier, setPendingTier] = useState<
    "handyman" | "renovation" | "general" | null
  >(null);
  const [pickedCategories, setPickedCategories] = useState<string[]>([]);
  const [modalSearch, setModalSearch] = useState("");

  // Check for success/cancel URL parameters
  useEffect(() => {
    const success = searchParams.get("success");
    const canceled = searchParams.get("canceled");
    const tier = searchParams.get("tier");
    const sessionId = searchParams.get("session_id");
    const founding = searchParams.get("founding");

    if (success === "true") {
      setShowSuccessMessage(true);
      setActivationTimedOut(false);
      setSuccessFoundingOffer(founding === "1");
      setSuccessTier(
        tier === "handyman" || tier === "renovation" || tier === "general"
          ? tier
          : null,
      );
      setTimeout(() => setShowSuccessMessage(false), 10000);

      // Activate selected categories stored before Stripe redirect
      const pendingKey = `pending_categories_${tier}`;
      const pendingCategories = (() => {
        try {
          return JSON.parse(localStorage.getItem(pendingKey) || "[]");
        } catch {
          return [];
        }
      })();

      if (sessionId && pendingCategories.length > 0) {
        setActivatingCategories(true);
        // Wait for authUser to be available
        const activate = async (userId: string) => {
          // Track purchase in Meta Pixel if we have tier pricing
          try {
            const { trackPurchase } = await import("@/lib/metaPixel");
            const tierPricing: Record<string, number> = {
              handyman: 49,
              renovation: 99,
              general: 149,
            };
            const price = tierPricing[tier || ""] || 49;
            trackPurchase(price, sessionId);
          } catch (trackErr) {
            console.error(
              "Meta Pixel Purchase tracking failed on subscriptions page:",
              trackErr,
            );
          }

          fetch("/api/subscriptions/activate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              sessionId,
              contractorId: userId,
              selectedCategories: pendingCategories,
            }),
          })
            .then((r) => r.json())
            .then((data) => {
              if (data.success) {
                localStorage.removeItem(pendingKey);
                fetchSubscriptions();
                setActivatingCategories(false);
              } else {
                setActivationTimedOut(true);
                setActivatingCategories(false);
              }
            })
            .catch((err) => {
              console.error("[Activate] Error:", err);
              setActivationTimedOut(true);
              setActivatingCategories(false);
            });
        };

        // authUser may not be loaded yet — poll briefly.
        // getUser() is a stable getter that captures authUser without triggering
        // TypeScript's `else`-branch narrowing to `null | never` inside closures.
        const getUser = (): typeof authUser => authUser;
        if (authUser) {
          activate(authUser.id);
        } else {
          const poll = setInterval(() => {
            // Re-read authUser each tick to detect when it loads
            void (function check() {
              const u = getUser();
              if (u) {
                clearInterval(poll);
                activate(u.id);
              }
            })();
          }, 300);
          setTimeout(() => {
            clearInterval(poll);
            setActivationTimedOut(true);
            setActivatingCategories(false);
          }, 5000);
        }
      }

      window.history.replaceState({}, "", "/contractor/subscriptions");
    }

    if (canceled === "true") {
      setShowCancelMessage(true);
      setTimeout(() => setShowCancelMessage(false), 8000);
      window.history.replaceState({}, "", "/contractor/subscriptions");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Fetch subscription data
  const fetchSubscriptions = async () => {
    if (!authUser) return;

    try {
      setLoading(true);
      const response = await fetch(
        `/api/subscriptions?contractorId=${authUser.id}`,
      );
      const data = await response.json();

      if (data.success) {
        setSubscriptions(data.subscriptions || []);
      } else {
        setError(data.error || "Failed to fetch subscriptions");
      }
    } catch (err) {
      console.error("Error fetching subscriptions:", err);
      setError("Failed to fetch subscriptions");
    } finally {
      setLoading(false);
    }
  };

  // Fetch billing history
  const fetchBillingHistory = async () => {
    if (!authUser) return;

    try {
      const response = await fetch(
        `/api/payments/dashboard?userId=${authUser.id}&role=contractor`,
      );
      const data = await response.json();

      if (data.success) {
        setTransactions(data.data.recentTransactions || []);
      }
    } catch (err) {
      console.error("Error fetching billing history:", err);
    }
  };

  const fetchCreditWallets = async () => {
    setCreditLoading(true);
    setCreditErrors({ lead: null, ai: null, universal: null });
    const [leadResult, aiResult, universalResult] = await Promise.allSettled([
      fetch("/api/contractor/lead-credits").then(async (response) => ({
        response,
        data: await response.json(),
      })),
      fetch("/api/contractor/ai-credits").then(async (response) => ({
        response,
        data: await response.json(),
      })),
      fetch("/api/contractor/universal-credits").then(async (response) => ({
        response,
        data: await response.json(),
      })),
    ]);

    setCreditWallets((current) => ({
      lead:
        leadResult.status === "fulfilled" && leadResult.value.response.ok
          ? leadResult.value.data
          : current.lead,
      ai:
        aiResult.status === "fulfilled" && aiResult.value.response.ok
          ? aiResult.value.data
          : current.ai,
      universal:
        universalResult.status === "fulfilled" &&
        universalResult.value.response.ok
          ? universalResult.value.data
          : current.universal,
    }));
    setCreditErrors({
      lead:
        leadResult.status === "fulfilled"
          ? leadResult.value.response.ok
            ? null
            : leadResult.value.data.error ||
              "Lead credit balance is unavailable."
          : "Unable to load lead credits.",
      ai:
        aiResult.status === "fulfilled"
          ? aiResult.value.response.ok
            ? null
            : aiResult.value.data.error || "AI credit balance is unavailable."
          : "Unable to load AI credits.",
      universal:
        universalResult.status === "fulfilled"
          ? universalResult.value.response.ok
            ? null
            : universalResult.value.data.error ||
              "Universal credit balance is unavailable."
          : "Unable to load universal credits.",
    });
    setCreditLoading(false);
  };

  useEffect(() => {
    if (searchParams.get("tab") !== "credits") return;
    setActiveTab("credits");
    if (authUser && !authLoading) void fetchCreditWallets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser, authLoading, searchParams]);

  useEffect(() => {
    if (authUser && !authLoading) {
      fetchSubscriptions();
      fetchBillingHistory();
    }
  }, [authUser, authLoading]);

  // Open category picker modal (or go straight to checkout for general tier)
  const handleTierSubscription = (
    tier: "handyman" | "renovation" | "general",
  ) => {
    if (!authUser) {
      toastError("Please sign in to subscribe to a plan");
      return;
    }
    setSelectedPlan(tier);
    if (tier === "general") {
      // All categories auto-selected — go directly to checkout using simple names
      handleProceedToCheckout(tier, [...SIMPLE_CATEGORIES]);
      return;
    }
    setPendingTier(tier);
    setPickedCategories([]);
    setModalSearch("");
    setShowCategoryModal(true);
  };

  // Deep-link support: arriving at /contractor/subscriptions?tier=... (from a
  // pricing CTA or onboarding) auto-opens the same category picker used by the
  // job-board flow, with the chosen tier preserved. Runs once auth is ready.
  const tierAutoOpenedRef = useRef(false);
  useEffect(() => {
    if (tierAutoOpenedRef.current) return;
    if (!authUser || authUser.role !== "contractor") return;
    if (searchParams.get("success") || searchParams.get("canceled")) return;
    const tierParam = searchParams.get("tier");
    if (
      tierParam === "handyman" ||
      tierParam === "renovation" ||
      tierParam === "general"
    ) {
      tierAutoOpenedRef.current = true;
      handleTierSubscription(tierParam);
      window.history.replaceState({}, "", "/contractor/subscriptions");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser, searchParams]);

  // Called from modal "Continue to Payment" button
  const handleProceedToCheckout = async (
    tier: "handyman" | "renovation" | "general",
    categories: string[],
  ) => {
    if (!authUser) return;
    if (!tier) return;

    setShowCategoryModal(false);

    try {
      setCheckoutLoading(tier);
      setError(null);

      // Save selected categories to localStorage before Stripe redirect
      // Store both raw IDs and normalized equivalents for failsafe matching
      localStorage.setItem(
        `pending_categories_${tier}`,
        JSON.stringify(categories),
      );
      localStorage.setItem(
        `pending_categories_normalized_${tier}`,
        JSON.stringify(categories.map((c) => normalizeCategory(c))),
      );

      const response = await fetch("/api/subscriptions/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contractorId: authUser.id,
          tier,
          email: authUser.email,
          selectedCategories: categories,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error("[Subscription] HTTP error:", response.status, errorText);
        let parsed: any = {};
        try {
          parsed = JSON.parse(errorText);
        } catch {}
        toastError(
          parsed.error || `Server error ${response.status}. Please try again.`,
        );
        setCheckoutLoading(null);
        return;
      }

      const data = await response.json();

      if (data.success && data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
      } else {
        toastError(
          data.error || "Failed to create checkout session. Please try again.",
        );
        setCheckoutLoading(null);
      }
    } catch (err) {
      console.error("[Subscription] Catch error:", err);
      toastError(
        "Failed to start checkout process. Please check your connection and try again.",
      );
      setCheckoutLoading(null);
    }
  };

  // Toggle a category in the picker modal
  const togglePickedCategory = (categoryId: string, maxAllowed: number) => {
    setPickedCategories((prev) => {
      if (prev.includes(categoryId))
        return prev.filter((c) => c !== categoryId);
      if (prev.length >= maxAllowed) return prev; // at limit
      return [...prev, categoryId];
    });
  };

  // Subscribe to a category
  const handleSubscribe = async (category: string) => {
    if (!authUser) return;

    try {
      setLoading(true);
      const response = await fetch("/api/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contractorId: authUser.id,
          category,
        }),
      });

      const data = await response.json();

      if (data.success) {
        // Redirect to Stripe Checkout
        if (data.checkoutUrl) {
          window.location.href = data.checkoutUrl;
        } else {
          // Refresh data
          await fetchSubscriptions();
        }
      } else {
        setError(data.error || "Failed to create subscription");
      }
    } catch (err) {
      console.error("Error creating subscription:", err);
      setError("Failed to create subscription");
    } finally {
      setLoading(false);
    }
  };

  // Cancel a subscription
  const handleCancel = async (subscriptionId: string) => {
    if (
      !confirm(
        "Are you sure you want to cancel this subscription? You will lose access to leads in this category at the end of your current billing period.",
      )
    ) {
      return;
    }

    try {
      setLoading(true);
      const response = await fetch(`/api/subscriptions`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscriptionId }),
      });

      const data = await response.json();

      if (data.success) {
        await fetchSubscriptions();
      } else {
        setError(data.error || "Failed to cancel subscription");
      }
    } catch (err) {
      console.error("Error canceling subscription:", err);
      setError("Failed to cancel subscription");
    } finally {
      setLoading(false);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-rose-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">Loading subscription data...</p>
        </div>
      </div>
    );
  }

  function CreditWalletCard({
    title,
    wallet,
    error,
    allowLeadRefunds = false,
    allowUniversalLeadRefunds = false,
  }: {
    title: string;
    wallet: CreditWalletSummary | null;
    error: string | null;
    allowLeadRefunds?: boolean;
    allowUniversalLeadRefunds?: boolean;
  }) {
    const displayedBalance =
      wallet?.spendableBalanceCredits ?? wallet?.balanceCredits ?? 0;
    return (
      <article className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <h3 className="text-lg font-bold text-gray-900">{title}</h3>
        {error ? (
          <p
            role="status"
            className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
          >
            {error}
          </p>
        ) : wallet ? (
          <>
            <p className="mt-3 text-3xl font-black text-brand">
              {displayedBalance}{" "}
              <span className="text-base font-semibold">credits</span>
            </p>
            {wallet.spendableBalanceCredits !== undefined &&
              wallet.spendableBalanceCredits !== wallet.balanceCredits && (
                <p className="mt-1 text-xs text-gray-500">
                  Includes {wallet.universalAiBalanceCredits ?? 0} purchased AI
                  credits.
                </p>
              )}
            {wallet.lowBalanceThresholdCredits !== undefined &&
              wallet.lowBalanceThresholdCredits !== null &&
              displayedBalance <= wallet.lowBalanceThresholdCredits && (
                <p
                  role="status"
                  className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
                >
                  Your AI credit balance is low. Review the available credit
                  options below.
                </p>
              )}
            {wallet.lifetimeSpentCredits !== undefined && (
              <p className="mt-3 text-sm text-gray-700">
                Lifetime AI credits spent:{" "}
                <strong>{wallet.lifetimeSpentCredits.toLocaleString()}</strong>
              </p>
            )}
            {wallet.autoPilotUsage && (
              <dl className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-xs">
                <div>
                  <dt className="text-gray-500">AutoPilot replies</dt>
                  <dd className="font-bold text-gray-900">
                    {wallet.autoPilotUsage.responses}
                  </dd>
                </div>
                <div>
                  <dt className="text-gray-500">Qualified conversations</dt>
                  <dd className="font-bold text-gray-900">
                    {wallet.autoPilotUsage.qualificationConversations}
                  </dd>
                </div>
                <div>
                  <dt className="text-gray-500">Estimates prepared</dt>
                  <dd className="font-bold text-gray-900">
                    {wallet.autoPilotUsage.estimatesPrepared}
                  </dd>
                </div>
              </dl>
            )}
            {wallet.purchasedAiBalanceCredits !== undefined &&
              wallet.purchasedAiBalanceCredits > 0 &&
              !wallet.universalAiFallbackEnabled && (
                <p className="mt-2 text-xs text-gray-600">
                  {wallet.purchasedAiBalanceCredits.toLocaleString()} purchased
                  AI-allocation credits are held separately and are not
                  spendable for AI until fallback is enabled and authorized.
                </p>
              )}
            {wallet.dailyCreditLimit !== undefined &&
              wallet.monthlyCreditLimit !== undefined && (
                <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-gray-600">
                  AI spending limits: {wallet.dailySpentCredits ?? 0} /{" "}
                  {wallet.dailyCreditLimit} credits today and{" "}
                  {wallet.monthlySpentCredits ?? 0} /{" "}
                  {wallet.monthlyCreditLimit} this month.
                </p>
              )}
            {(wallet.leadBalanceCredits !== undefined ||
              wallet.aiBalanceCredits !== undefined) && (
              <dl className="mt-3 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-sm">
                <div>
                  <dt className="text-gray-500">Lead allocation</dt>
                  <dd className="font-bold text-gray-900">
                    {wallet.leadBalanceCredits ?? 0} credits
                  </dd>
                </div>
                <div>
                  <dt className="text-gray-500">AI allocation</dt>
                  <dd className="font-bold text-gray-900">
                    {wallet.aiBalanceCredits ?? 0} credits
                  </dd>
                </div>
              </dl>
            )}
            <h4 className="mt-5 text-sm font-bold text-gray-800">
              Recent transactions
            </h4>
            {title === "AI credits" && (
              <AiCreditPurchase purchase={wallet.creditPurchase} />
            )}
            {wallet.transactions.length ? (
              <ul className="mt-2 divide-y divide-gray-100">
                {wallet.transactions.map((transaction) => (
                  <li
                    key={transaction.id}
                    className="flex items-start justify-between gap-3 py-3 text-sm"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold text-gray-800">
                        {transaction.note ||
                          transaction.kind.replace(/_/g, " ")}
                      </span>
                      {transaction.source !== "legacy" && (
                        <span className="block text-xs capitalize text-gray-500">
                          {transaction.source.replace(/_/g, " ")} source
                        </span>
                      )}
                      {transaction.operationType && (
                        <span className="block text-xs capitalize text-gray-500">
                          {transaction.operationType === "autopilot"
                            ? "AutoPilot response"
                            : "AI assistant operation"}
                        </span>
                      )}
                      {transaction.status && (
                        <span className="block text-xs capitalize text-gray-500">
                          {transaction.status.replace(/_/g, " ")}
                        </span>
                      )}
                      {transaction.purpose && (
                        <span className="block text-xs capitalize text-gray-500">
                          {transaction.purpose} allocation
                        </span>
                      )}
                      {transaction.receiptUrl && (
                        <a
                          href={transaction.receiptUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-block text-xs font-semibold text-brand underline"
                        >
                          View Stripe receipt
                        </a>
                      )}
                      {typeof transaction.inputTokens === "number" &&
                        typeof transaction.outputTokens === "number" && (
                          <span className="block text-xs text-gray-500">
                            {transaction.inputTokens.toLocaleString()} input /{" "}
                            {transaction.outputTokens.toLocaleString()} output
                            tokens
                          </span>
                        )}
                      {(allowLeadRefunds || allowUniversalLeadRefunds) &&
                        wallet.refundReportingEnabled &&
                        transaction.kind === "lead_unlock" && (
                          <LeadCreditProblemReport
                            transactionId={transaction.id}
                            walletType={
                              allowUniversalLeadRefunds ? "universal" : "lead"
                            }
                            refunded={transaction.refunded ?? false}
                            request={transaction.refundRequest ?? null}
                          />
                        )}
                      <time
                        className="text-xs text-gray-500"
                        dateTime={transaction.createdAt}
                      >
                        {new Date(transaction.createdAt).toLocaleDateString()}
                      </time>
                    </span>
                    <span
                      className={
                        transaction.creditsDelta > 0
                          ? "font-bold text-green-700"
                          : "font-bold text-gray-700"
                      }
                    >
                      {transaction.creditsDelta > 0 ? "+" : ""}
                      {transaction.creditsDelta}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-gray-500">
                No credit transactions yet.
              </p>
            )}
          </>
        ) : (
          <p className="mt-3 text-sm text-gray-600">
            Balance and transaction history are unavailable until this credit
            system is approved and configured.
          </p>
        )}
        <p className="mt-4 border-t border-gray-100 pt-3 text-xs text-gray-500">
          {wallet?.creditPurchase?.enabled
            ? "AI credit purchases use the separately gated one-time Stripe checkout."
            : "Credit purchases and paid access are not active."}
        </p>
      </article>
    );
  }

  if (!authUser || authUser.role !== "contractor") {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-gray-900 mb-4">
            Access Denied
          </h1>
          <p className="text-gray-600">
            This page is only available to contractors.
          </p>
        </div>
      </div>
    );
  }

  const activeSubscriptions = subscriptions.filter(
    (sub) => sub.status === "active",
  );
  const totalMonthlyFees = activeSubscriptions.reduce(
    (sum, sub) => sum + sub.monthlyPrice,
    0,
  );
  const subscribedCategories = new Set(
    subscriptions.map((sub) => sub.category),
  );
  const activeCategoryLabels = activeSubscriptions.map((subscription) => {
    const categoryConfig = getCategoryById(subscription.category);
    return categoryConfig?.name || normalizeCategory(subscription.category);
  });

  // Filter function for categories
  const getFilteredCategoryGroups = () => {
    return CATEGORY_GROUPS.map((group) => ({
      ...group,
      categories: group.categories.filter((category) => {
        // Search term filter
        if (
          searchTerm &&
          !category.name.toLowerCase().includes(searchTerm.toLowerCase())
        ) {
          return false;
        }

        // Price filter
        if (priceFilter !== "all") {
          if (priceFilter === "low" && category.monthlyPrice > 25) return false;
          if (
            priceFilter === "medium" &&
            (category.monthlyPrice <= 25 || category.monthlyPrice > 49)
          )
            return false;
          if (priceFilter === "high" && category.monthlyPrice <= 49)
            return false;
        }

        // Status filter
        const subscription = subscriptions.find(
          (sub) => sub.category === category.id,
        );
        if (statusFilter !== "all") {
          if (statusFilter === "subscribed" && !subscription) return false;
          if (statusFilter === "unsubscribed" && subscription) return false;
          if (
            statusFilter === "active" &&
            (!subscription || subscription.status !== "active")
          )
            return false;
          if (
            statusFilter === "inactive" &&
            subscription &&
            subscription.status === "active"
          )
            return false;
        }

        return true;
      }),
    }))
      .filter(
        (group) =>
          categoryGroupFilter === "all" || group.id === categoryGroupFilter,
      )
      .filter((group) => group.categories.length > 0);
  };

  return (
    <Elements stripe={stripePromise}>
      <div className="min-h-screen bg-gray-50">
        {/* New Contractor Offer */}
        {FOUNDING_OFFER_ENABLED && subscriptions.length === 0 && !loading && (
          <FoundingContractorSection compact />
        )}
        <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 pb-12">
          {/* Success Message */}
          {showSuccessMessage && (
            <div className="mb-6 bg-green-50 border border-green-200 rounded-md p-4 flex items-start">
              <svg
                className="w-5 h-5 text-green-600 mt-0.5 mr-3 flex-shrink-0"
                fill="currentColor"
                viewBox="0 0 20 20"
              >
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                  clipRule="evenodd"
                />
              </svg>
              <div className="flex-1">
                <h3 className="text-green-800 font-medium">
                  {activatingCategories
                    ? "Activating your categories..."
                    : "Subscription Activated!"}
                </h3>
                {successFoundingOffer && successTier ? (
                  <p className="text-green-700 mt-1">
                    New Contractor Offer applied — you were charged{" "}
                    <strong>$0.99</strong> for your first month. Your
                    subscription renews at the regular{" "}
                    <strong>
                      {TIER_REGULAR_PRICE_LABEL[successTier]}/month
                    </strong>{" "}
                    starting next billing cycle. Cancel anytime. Your paid
                    categories are being activated now.
                  </p>
                ) : (
                  <p className="text-green-700 mt-1">
                    Your subscription payment was successful. Your paid
                    categories are being activated now.
                  </p>
                )}
                {activatingCategories && (
                  <p className="text-green-700 text-sm mt-2">
                    Activating your categories...
                  </p>
                )}
                {activationTimedOut && (
                  <p className="text-amber-700 text-sm mt-2">
                    Payment succeeded, but category activation is still syncing.
                    Refresh this page in a moment if your categories do not
                    appear.
                  </p>
                )}
                <button
                  onClick={() => setShowSuccessMessage(false)}
                  className="text-green-600 hover:text-green-800 text-sm font-medium mt-2"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Cancel Message */}
          {showCancelMessage && (
            <div className="mb-6 bg-yellow-50 border border-yellow-200 rounded-md p-4 flex items-start">
              <svg
                className="w-5 h-5 text-yellow-600 mt-0.5 mr-3 flex-shrink-0"
                fill="currentColor"
                viewBox="0 0 20 20"
              >
                <path
                  fillRule="evenodd"
                  d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                  clipRule="evenodd"
                />
              </svg>
              <div className="flex-1">
                <h3 className="text-yellow-800 font-medium">
                  Checkout Canceled
                </h3>
                <p className="text-yellow-700 mt-1">
                  No payment was processed. You can try again anytime by
                  selecting a subscription tier below.
                </p>
                <button
                  onClick={() => setShowCancelMessage(false)}
                  className="text-yellow-600 hover:text-yellow-800 text-sm font-medium mt-2"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Error Alert */}
          {error && (
            <div className="mb-6 bg-red-50 border border-red-200 rounded-md p-4">
              <div className="flex">
                <div className="ml-3">
                  <h3 className="text-sm font-medium text-red-800">Error</h3>
                  <div className="mt-2 text-sm text-red-700">{error}</div>
                </div>
                <button
                  onClick={() => setError(null)}
                  className="ml-auto text-red-400 hover:text-red-600"
                >
                  ×
                </button>
              </div>
            </div>
          )}

          {/* Compact intro banner */}
          <div className="bg-white rounded-2xl shadow-sm border border-rose-100 px-4 py-5 mb-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-xl font-black text-gray-900">
                  Get More Jobs — Keep 100% of Your Earnings
                </h2>
                <p className="text-sm text-gray-600 mt-1">
                  No commission. Flat monthly fee. Unlimited job applications in
                  your categories.
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-gray-500 flex-shrink-0">
                <span className="flex items-center gap-1">
                  ✓ <span className="font-medium">No hidden fees</span>
                </span>
                <span className="flex items-center gap-1">
                  ✓ <span className="font-medium">Cancel anytime</span>
                </span>
              </div>
            </div>
          </div>

          <section
            aria-labelledby="proposed-monetization-heading"
            className="mb-8 space-y-6 rounded-3xl border-2 border-amber-300 bg-amber-50 p-4 md:p-8"
          >
            <div className="mx-auto max-w-3xl text-center">
              <p className="text-sm font-black uppercase tracking-wide text-amber-800">
                Upcoming configuration · Preview only
              </p>
              <h2
                id="proposed-monetization-heading"
                className="mt-2 text-2xl font-black text-gray-900 md:text-3xl"
              >
                Proposed Contractor Plans
              </h2>
              <p className="mt-2 text-sm text-gray-700">
                These CAD prices and credit allowances are not available for
                purchase. No new subscription, trial, credit purchase, or charge
                is activated by this preview. Existing trade categories and
                customer entitlements are unchanged.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {PROPOSED_CONTRACTOR_PLANS.map((plan) => {
                const planCategoryGroupIds = new Set<string>(
                  plan.categoryGroupIds,
                );
                const tradeGroups = CATEGORY_GROUPS.filter((group) =>
                  planCategoryGroupIds.has(group.id),
                );
                return (
                  <article
                    key={plan.id}
                    className="flex flex-col rounded-2xl border border-amber-200 bg-white p-5 shadow-sm"
                  >
                    <h3 className="text-lg font-black text-gray-900">
                      {plan.name}
                    </h3>
                    <p className="mt-1 text-2xl font-black text-brand">
                      ${plan.monthlyPriceCad.toLocaleString("en-CA")}
                      <span className="text-sm font-semibold text-gray-600">
                        {" "}
                        CAD/month
                      </span>
                    </p>
                    <dl className="mt-4 space-y-2 text-sm">
                      <div className="flex justify-between gap-3">
                        <dt className="text-gray-600">Monthly lead credits</dt>
                        <dd className="font-bold text-gray-900">
                          {formatCreditAmount(plan.monthlyLeadCredits)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-gray-600">Monthly AI credits</dt>
                        <dd className="font-bold text-gray-900">
                          {formatCreditAmount(plan.monthlyAiCredits)}
                        </dd>
                      </div>
                    </dl>
                    <p className="mt-4 text-xs leading-5 text-gray-600">
                      Trade taxonomy reference:{" "}
                      {tradeGroups.map((group) => group.name).join(", ")}. This
                      preview mapping does not grant category access.
                    </p>
                    <button
                      type="button"
                      disabled
                      className="mt-5 cursor-not-allowed rounded-xl border border-gray-300 bg-gray-100 px-4 py-2 text-sm font-bold text-gray-500"
                    >
                      Upcoming — not available for purchase
                    </button>
                  </article>
                );
              })}
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              <section className="rounded-2xl border border-amber-200 bg-white p-5">
                <h3 className="text-lg font-black text-gray-900">
                  Proposed seven-day trial
                </h3>
                <p className="mt-2 text-sm text-gray-700">
                  One introductory trial per business:{" "}
                  {formatCreditAmount(PROPOSED_TRIAL.leadCredits)} lead credits
                  and {formatCreditAmount(PROPOSED_TRIAL.aiCredits)} AI credits
                  for {PROPOSED_TRIAL.durationDays} days. Monthly plan
                  allowances begin only after the first successful paid invoice.
                </p>
                <p className="mt-2 text-sm text-gray-700">
                  If enabled later, the selected plan renews at its displayed
                  monthly CAD price. Cancel before the trial ends to avoid the
                  first monthly renewal charge; cancellation terms will be shown
                  at checkout. The trial is not currently available.
                </p>
              </section>

              <section className="rounded-2xl border border-amber-200 bg-white p-5">
                <h3 className="text-lg font-black text-gray-900">
                  Proposed pay-as-you-go credits
                </h3>
                <p className="mt-2 text-sm text-gray-700">
                  {QUOTEXBERT_CREDITS_PER_CAD} QuoteXbert Credits represent CAD
                  $1 of standard credit purchasing power. Purchased credits are
                  intended for eligible out-of-category lead unlocks and
                  personal AI assistant usage. Opt-in AutoPilot activity would
                  use AI credits only; subscription lead and AI allowances
                  remain separate.
                </p>
                <ul className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
                  {PROPOSED_UNIVERSAL_CREDIT_PACKAGES.map((pack) => (
                    <li
                      key={pack.priceCad}
                      className="rounded-lg bg-amber-50 px-3 py-2 text-center font-semibold text-gray-800"
                    >
                      ${pack.priceCad} CAD · {formatCreditAmount(pack.credits)}{" "}
                      credits
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-gray-600">
                  These packages are preview-only. Subscribed-category leads
                  remain included and must not incur a second charge.
                </p>
              </section>
            </div>
          </section>

          {/* ── Pricing Tiers ── */}
          <div className="bg-gradient-to-br from-rose-50 via-orange-50 to-amber-50 rounded-3xl shadow-xl p-4 md:p-8 mb-8">
            <div className="text-center mb-6">
              <h2 className="text-3xl md:text-4xl font-black text-brand mb-2">
                Existing Subscription Options
              </h2>
              <p className="text-gray-600 text-sm md:text-base">
                Existing options remain unchanged. The proposed plans above are
                not purchasable.
              </p>
              {selectedPlan && (
                <div className="mt-3 inline-flex items-center gap-2 bg-green-100 text-green-800 px-4 py-2 rounded-full text-sm font-semibold">
                  ✓{" "}
                  {selectedPlan === "handyman"
                    ? "Handyman ($49/mo)"
                    : selectedPlan === "renovation"
                      ? "Renovation Xbert ($99/mo)"
                      : "General Contractor ($149/mo)"}{" "}
                  selected — complete payment below
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 pt-8 max-w-5xl mx-auto items-stretch">
              {/* Handyman Tier */}
              <div className="group relative isolate min-w-0 w-full h-full">
                <div
                  className={`absolute -inset-1 rounded-3xl blur-xl transition duration-500 ${selectedPlan === "handyman" ? "bg-green-400 opacity-80" : "bg-gradient-to-br from-green-400 via-emerald-500 to-teal-600 opacity-50 group-hover:opacity-80"}`}
                ></div>
                <div
                  className={`relative bg-white rounded-3xl shadow-2xl p-6 md:p-8 transition-shadow duration-300 h-full flex flex-col ${selectedPlan === "handyman" ? "border-4 border-green-500 ring-4 ring-green-200" : "border-4 border-green-400 hover:shadow-3xl"}`}
                >
                  <div className="absolute -top-4 left-1/2 transform -translate-x-1/2 z-10">
                    <span className="bg-gradient-to-r from-green-500 to-emerald-600 text-white px-6 py-2 rounded-full text-xs font-black shadow-lg">
                      STARTER
                    </span>
                  </div>

                  <div className="text-center mt-4 flex flex-1 flex-col">
                    <div className="text-5xl mb-4">🔧</div>
                    <h3 className="text-2xl font-black text-gray-900 mb-2">
                      Handyman
                    </h3>
                    <div className="mb-3">
                      <span className="text-5xl font-black bg-gradient-to-r from-green-500 to-emerald-700 bg-clip-text text-transparent">
                        $49
                      </span>
                      <span className="text-gray-600 font-bold text-lg">
                        /month
                      </span>
                    </div>
                    {FOUNDING_OFFER_ENABLED && subscriptions.length === 0 && (
                      <div className="bg-amber-50 border border-amber-300 rounded-xl px-3 py-2 mb-3">
                        <p className="text-xs font-black text-amber-800">
                          🎉 First Month $0.99
                        </p>
                        <p className="text-[11px] text-amber-700">
                          Then $49.00/month · New contractor offer · Cancel
                          anytime
                        </p>
                      </div>
                    )}
                    <div className="bg-green-50 rounded-xl p-3 mb-5 border border-green-200">
                      <p className="text-sm font-black text-green-800">
                        3 Categories — Perfect for solo contractors
                      </p>
                    </div>

                    <ul className="text-left space-y-2 mb-6 flex-1">
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-green-600 font-bold">✓</span>{" "}
                        Choose any 3 job categories
                      </li>
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-green-600 font-bold">✓</span>{" "}
                        Unlimited job applications
                      </li>
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-green-600 font-bold">✓</span>{" "}
                        Direct homeowner messaging
                      </li>
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-green-600 font-bold">✓</span>{" "}
                        Contractor directory listing
                      </li>
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-green-600 font-bold">✓</span>{" "}
                        Cancel anytime
                      </li>
                    </ul>

                    <button
                      onClick={() => handleTierSubscription("handyman")}
                      disabled={checkoutLoading !== null}
                      className={`w-full rounded-xl font-black text-base py-3.5 transition-all shadow-lg disabled:opacity-50 disabled:cursor-not-allowed ${selectedPlan === "handyman" ? "bg-green-600 text-white ring-2 ring-green-300" : "bg-gradient-to-r from-green-500 to-emerald-600 text-white hover:from-green-600 hover:to-emerald-700"}`}
                    >
                      {checkoutLoading === "handyman" ? (
                        <span className="flex items-center justify-center gap-2">
                          <span className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></span>
                          Processing...
                        </span>
                      ) : selectedPlan === "handyman" ? (
                        "✓ Selected — Proceed to Payment"
                      ) : (
                        "Get Access →"
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Renovation Xbert Tier */}
              <div className="group relative isolate min-w-0 w-full h-full">
                <div
                  className={`absolute -inset-1 rounded-3xl blur-xl transition duration-500 ${selectedPlan === "renovation" ? "bg-brand opacity-90" : "bg-gradient-to-br from-brand-dark via-brand to-brand-light opacity-60 group-hover:opacity-90"}`}
                ></div>
                <div
                  className={`relative bg-white rounded-3xl shadow-2xl p-6 md:p-8 transition-shadow duration-300 h-full flex flex-col ${selectedPlan === "renovation" ? "border-4 border-brand ring-4 ring-brand/20" : "border-4 border-brand/40 hover:shadow-3xl"}`}
                >
                  <div className="absolute -top-5 left-1/2 transform -translate-x-1/2 z-30">
                    <span className="bg-brand text-white px-8 py-2.5 rounded-full text-sm font-black shadow-2xl border-2 border-white whitespace-nowrap">
                      ⭐ MOST POPULAR
                    </span>
                  </div>
                  <div className="text-center mt-4 flex flex-1 flex-col">
                    <div className="text-5xl mb-4">🏗️</div>
                    <h3 className="text-2xl font-black text-gray-900 mb-2">
                      Renovation Xbert
                    </h3>
                    <div className="mb-3">
                      <span className="text-5xl font-black text-brand">
                        $99
                      </span>
                      <span className="text-gray-600 font-bold text-lg">
                        /month
                      </span>
                    </div>
                    {FOUNDING_OFFER_ENABLED && subscriptions.length === 0 && (
                      <div className="bg-amber-50 border border-amber-300 rounded-xl px-3 py-2 mb-3">
                        <p className="text-xs font-black text-amber-800">
                          🎉 First Month $0.99
                        </p>
                        <p className="text-[11px] text-amber-700">
                          Then $99.00/month · New contractor offer · Cancel
                          anytime
                        </p>
                      </div>
                    )}
                    <div className="bg-brand/5 rounded-xl p-3 mb-5 border border-brand/20">
                      <p className="text-sm font-black text-brand-dark">
                        6 Categories — Best value for growing businesses
                      </p>
                    </div>
                    <ul className="text-left space-y-2 mb-6 flex-1">
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-brand font-bold">✓</span> Choose
                        any 6 job categories
                      </li>
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-brand font-bold">✓</span>{" "}
                        Unlimited job applications
                      </li>
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-brand font-bold">✓</span> Priority
                        in search results
                      </li>
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-brand font-bold">✓</span> Featured
                        contractor badge
                      </li>
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-brand font-bold">✓</span>{" "}
                        Portfolio showcase
                      </li>
                    </ul>
                    <button
                      onClick={() => handleTierSubscription("renovation")}
                      disabled={checkoutLoading !== null}
                      className={`w-full rounded-xl font-black text-base py-3.5 transition-all shadow-lg disabled:opacity-50 disabled:cursor-not-allowed ${selectedPlan === "renovation" ? "bg-brand text-white ring-2 ring-brand-light" : "bg-brand text-white hover:bg-brand-dark"}`}
                    >
                      {checkoutLoading === "renovation" ? (
                        <span className="flex items-center justify-center gap-2">
                          <span className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></span>
                          Processing...
                        </span>
                      ) : selectedPlan === "renovation" ? (
                        "✓ Selected — Proceed to Payment"
                      ) : (
                        "🚀 Get Access →"
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* General Contractor Tier */}
              <div className="group relative isolate min-w-0 w-full h-full sm:col-span-2 lg:col-span-1">
                <div
                  className={`absolute -inset-1 rounded-3xl blur-xl transition duration-500 ${selectedPlan === "general" ? "bg-brand-light opacity-80" : "bg-brand opacity-50 group-hover:opacity-80"}`}
                ></div>
                <div
                  className={`relative bg-white rounded-3xl shadow-2xl p-6 md:p-8 transition-shadow duration-300 h-full flex flex-col ${selectedPlan === "general" ? "border-4 border-brand ring-4 ring-brand/20" : "border-4 border-brand/40 hover:shadow-3xl"}`}
                >
                  <div className="absolute -top-4 left-1/2 transform -translate-x-1/2">
                    <span className="bg-brand text-white px-6 py-2 rounded-full text-xs font-black shadow-lg">
                      PRO
                    </span>
                  </div>
                  <div className="text-center mt-4 flex flex-1 flex-col">
                    <div className="text-5xl mb-4">👷</div>
                    <h3 className="text-2xl font-black text-gray-900 mb-2">
                      General Contractor
                    </h3>
                    <div className="mb-3">
                      <span className="text-5xl font-black text-brand">
                        $149
                      </span>
                      <span className="text-gray-600 font-bold text-lg">
                        /month
                      </span>
                    </div>
                    {FOUNDING_OFFER_ENABLED && subscriptions.length === 0 && (
                      <div className="bg-amber-50 border border-amber-300 rounded-xl px-3 py-2 mb-3">
                        <p className="text-xs font-black text-amber-800">
                          🎉 First Month $0.99
                        </p>
                        <p className="text-[11px] text-amber-700">
                          Then $149.00/month · New contractor offer · Cancel
                          anytime
                        </p>
                      </div>
                    )}
                    <div className="bg-brand/5 rounded-xl p-3 mb-5 border border-brand/20">
                      <p className="text-sm font-black text-brand-dark">
                        ALL Categories — Full-service contractors
                      </p>
                    </div>
                    <ul className="text-left space-y-2 mb-6 flex-1">
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-brand font-bold">✓</span> ALL job
                        categories included
                      </li>
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-brand font-bold">✓</span>{" "}
                        Unlimited job applications
                      </li>
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-brand font-bold">✓</span> Top
                        priority in search results
                      </li>
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-brand font-bold">✓</span> Premium
                        contractor badge
                      </li>
                      <li className="flex items-center gap-2 text-sm text-gray-700">
                        <span className="text-brand font-bold">✓</span> Featured
                        homepage placement
                      </li>
                    </ul>
                    <button
                      onClick={() => handleTierSubscription("general")}
                      disabled={checkoutLoading !== null}
                      className={`w-full rounded-xl font-black text-base py-3.5 transition-all shadow-lg disabled:opacity-50 disabled:cursor-not-allowed ${selectedPlan === "general" ? "bg-brand text-white ring-2 ring-brand-light" : "bg-brand text-white hover:bg-brand-dark"}`}
                    >
                      {checkoutLoading === "general" ? (
                        <span className="flex items-center justify-center gap-2">
                          <span className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></span>
                          Processing...
                        </span>
                      ) : selectedPlan === "general" ? (
                        "✓ Selected — Proceed to Payment"
                      ) : (
                        "👑 Get Access →"
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Trust Badges */}
            <div className="mt-6 pt-5 border-t border-gray-200">
              <div className="flex flex-wrap justify-center items-center gap-6 text-xs text-gray-500">
                <span>
                  ✓ <span className="font-semibold">No Hidden Fees</span>
                </span>
                <span>
                  ✓ <span className="font-semibold">Cancel Anytime</span>
                </span>
                <span>
                  ✓{" "}
                  <span className="font-semibold">
                    Switch Categories Monthly
                  </span>
                </span>
                <span>
                  ✓ <span className="font-semibold">No Per-Lead Charges</span>
                </span>
              </div>
            </div>
          </div>

          {/* Summary Cards - Compact */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            <div className="bg-white rounded-lg shadow p-4 border-l-4 border-rose-700">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-gray-600 uppercase">
                    Active Subscriptions
                  </p>
                  <p className="text-2xl font-bold text-gray-900 mt-1">
                    {activeSubscriptions.length}
                  </p>
                </div>
                <div className="text-2xl">📊</div>
              </div>
            </div>

            <div className="bg-white rounded-lg shadow p-4 border-l-4 border-green-500">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-gray-600 uppercase">
                    Monthly Total
                  </p>
                  <p className="text-2xl font-bold text-gray-900 mt-1">
                    ${totalMonthlyFees.toFixed(2)}
                  </p>
                </div>
                <div className="text-2xl">💰</div>
              </div>
            </div>

            <div className="bg-white rounded-lg shadow p-4 border-l-4 border-rose-500">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-gray-600 uppercase">
                    Leads This Month
                  </p>
                  <p className="text-2xl font-bold text-gray-900 mt-1">
                    {activeSubscriptions.reduce(
                      (sum, sub) => sum + sub.leadsThisMonth,
                      0,
                    )}
                  </p>
                </div>
                <div className="text-2xl">🎯</div>
              </div>
            </div>
          </div>

          {/* Current Subscriptions - Streamlined */}
          {subscriptions.length > 0 && (
            <div className="bg-white rounded-lg shadow mb-6">
              <div className="px-6 py-4 border-b border-gray-200 bg-gradient-to-r from-rose-50 to-orange-50">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold text-gray-900">
                      Your Subscription
                    </h2>
                    <p className="text-sm text-gray-700 mt-1">
                      {activeSubscriptions.length} active{" "}
                      {activeSubscriptions.length === 1
                        ? "category"
                        : "categories"}{" "}
                      included
                      {activeSubscriptions[0]?.currentPeriodEnd
                        ? ` • renews ${new Date(activeSubscriptions[0].currentPeriodEnd).toLocaleDateString()}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => setActiveTab("billing")}
                      className="px-3 py-2 text-sm font-semibold rounded-lg border border-gray-300 text-gray-700 hover:bg-white"
                    >
                      Manage Billing
                    </button>
                    <button
                      onClick={() => setActiveTab("subscriptions")}
                      className="px-3 py-2 text-sm font-semibold rounded-lg bg-brand text-white hover:bg-[#6b001b]"
                    >
                      Upgrade Plan
                    </button>
                    <button
                      onClick={() => setActiveTab("subscriptions")}
                      className="px-3 py-2 text-sm font-semibold rounded-lg border border-brand text-brand hover:bg-rose-50"
                    >
                      Add Categories
                    </button>
                  </div>
                </div>
              </div>
              <div className="p-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-5 text-sm">
                  <div>
                    <p className="text-gray-500">Billing status</p>
                    <p className="font-semibold text-gray-900">
                      {activeSubscriptions[0]?.status ||
                        subscriptions[0]?.status ||
                        "inactive"}
                    </p>
                  </div>
                  <div>
                    <p className="text-gray-500">Monthly price</p>
                    <p className="font-semibold text-gray-900">
                      ${totalMonthlyFees.toFixed(2)}
                    </p>
                  </div>
                  <div>
                    <p className="text-gray-500">Active categories</p>
                    <p className="font-semibold text-gray-900">
                      {activeCategoryLabels.length}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeSubscriptions.map((subscription) => {
                    const categoryConfig = getCategoryById(
                      subscription.category,
                    );
                    return (
                      <span
                        key={subscription.id}
                        className="inline-flex items-center gap-2 rounded-full border border-green-200 bg-green-50 px-3 py-1.5 text-sm font-semibold text-green-800"
                      >
                        {categoryConfig?.name ||
                          normalizeCategory(subscription.category)}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Tab Navigation */}
          <div className="mb-6">
            <div className="border-b border-gray-200">
              <nav className="-mb-px flex min-w-max space-x-6 overflow-x-auto sm:space-x-8">
                <button
                  onClick={() => setActiveTab("subscriptions")}
                  className={`py-4 px-1 border-b-4 font-bold text-base ${
                    activeTab === "subscriptions"
                      ? "border-rose-500 text-rose-600"
                      : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
                  }`}
                >
                  📦 Plan Details
                </button>
                <button
                  onClick={() => setActiveTab("billing")}
                  className={`py-4 px-1 border-b-4 font-bold text-base ${
                    activeTab === "billing"
                      ? "border-rose-500 text-rose-600"
                      : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
                  }`}
                >
                  💳 Billing History
                </button>
                <button
                  onClick={() => {
                    setActiveTab("credits");
                    void fetchCreditWallets();
                  }}
                  className={`py-4 px-1 border-b-4 font-bold text-base ${
                    activeTab === "credits"
                      ? "border-rose-500 text-rose-600"
                      : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
                  }`}
                >
                  Credit Balances
                </button>
              </nav>
            </div>
          </div>

          {/* Tab Content */}
          {activeTab === "subscriptions" && (
            <div className="space-y-6">
              {/* Plan Comparison */}
              <div className="bg-gradient-to-br from-white to-gray-50 rounded-3xl shadow-2xl p-8 border-2 border-gray-200">
                <h2 className="text-3xl font-black text-center mb-8 bg-gradient-to-r from-gray-800 to-gray-600 bg-clip-text text-transparent">
                  What's Included in Each Plan
                </h2>

                {/* Mobile: stacked feature rows */}
                <div className="md:hidden space-y-0 border border-gray-200 rounded-2xl overflow-hidden">
                  {/* Plan headers */}
                  <div className="grid grid-cols-4 bg-gray-50 border-b-2 border-gray-200">
                    <div className="py-3 px-2 text-xs font-bold text-gray-500 uppercase">
                      Feature
                    </div>
                    <div className="py-3 px-1 text-center border-l border-gray-200">
                      <div className="text-base">🔧</div>
                      <div className="text-xs font-black text-gray-800 leading-tight">
                        Handyman
                      </div>
                      <div className="text-xs font-bold text-green-700">
                        $49/mo
                      </div>
                    </div>
                    <div className="py-3 px-1 text-center border-l border-gray-200 bg-orange-50">
                      <div className="text-base">🏗️</div>
                      <div className="text-xs font-black text-gray-800 leading-tight">
                        Renovation
                      </div>
                      <div className="text-xs font-bold text-orange-700">
                        $99/mo
                      </div>
                    </div>
                    <div className="py-3 px-1 text-center border-l border-gray-200">
                      <div className="text-base">👷</div>
                      <div className="text-xs font-black text-gray-800 leading-tight">
                        General
                      </div>
                      <div className="text-xs font-bold text-rose-700">
                        $149/mo
                      </div>
                    </div>
                  </div>
                  {[
                    { label: "Categories", vals: ["3", "6", "ALL"] },
                    { label: "Job Applications", vals: ["✓", "✓", "✓"] },
                    { label: "Messaging", vals: ["✓", "✓", "✓"] },
                    { label: "Profile Page", vals: ["✓", "✓", "✓"] },
                    { label: "Priority Search", vals: ["—", "✓", "✓"] },
                    { label: "Featured Badge", vals: ["—", "✓", "✓"] },
                    { label: "Portfolio", vals: ["—", "✓", "✓"] },
                    { label: "Homepage Spot", vals: ["—", "—", "✓"] },
                    { label: "Acct Manager", vals: ["—", "—", "✓"] },
                  ].map((row, i) => (
                    <div
                      key={row.label}
                      className={`grid grid-cols-4 border-b border-gray-100 last:border-0 ${i % 2 === 1 ? "bg-gray-50/60" : ""}`}
                    >
                      <div className="py-3 px-2 text-xs font-semibold text-gray-700 flex items-center">
                        {row.label}
                      </div>
                      {row.vals.map((v, j) => (
                        <div
                          key={j}
                          className={`py-3 px-1 text-center border-l border-gray-100 flex items-center justify-center ${j === 1 ? "bg-orange-50/60" : ""}`}
                        >
                          <span
                            className={`text-sm font-bold ${v === "✓" && j === 0 ? "text-green-600" : v === "✓" && j === 1 ? "text-orange-600" : v === "✓" ? "text-rose-700" : v === "—" ? "text-gray-300" : j === 0 ? "text-green-700 text-xs" : j === 1 ? "text-orange-700 text-xs" : "text-rose-700 text-xs"}`}
                          >
                            {v}
                          </span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>

                {/* Desktop: full table */}
                <div className="overflow-x-auto hidden md:block">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b-2 border-gray-300">
                        <th className="text-left py-4 px-4 text-sm font-bold text-gray-600 uppercase">
                          Feature
                        </th>
                        <th className="text-center py-4 px-4">
                          <div className="text-2xl mb-1">🔧</div>
                          <div className="font-black text-lg">Handyman</div>
                          <div className="text-sm text-gray-600">$49/mo</div>
                        </th>
                        <th className="text-center py-4 px-4 bg-orange-50 rounded-t-xl">
                          <div className="text-2xl mb-1">🏗️</div>
                          <div className="font-black text-lg">
                            Renovation Xbert
                          </div>
                          <div className="text-sm text-gray-600">$99/mo</div>
                        </th>
                        <th className="text-center py-4 px-4">
                          <div className="text-2xl mb-1">👷</div>
                          <div className="font-black text-lg">
                            General Contractor
                          </div>
                          <div className="text-sm text-gray-600">$149/mo</div>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-b border-gray-200">
                        <td className="py-4 px-4 font-semibold">
                          Job Categories
                        </td>
                        <td className="text-center py-4 px-4 font-black text-green-600">
                          3 Categories
                        </td>
                        <td className="text-center py-4 px-4 bg-orange-50 font-black text-orange-600">
                          6 Categories
                        </td>
                        <td className="text-center py-4 px-4 font-black text-rose-700">
                          ALL 10+ Categories
                        </td>
                      </tr>
                      <tr className="border-b border-gray-200 bg-gray-50">
                        <td className="py-4 px-4 font-semibold">
                          Job Applications
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-2xl text-green-600">✓</span>
                        </td>
                        <td className="text-center py-4 px-4 bg-orange-50">
                          <span className="text-2xl text-orange-600">✓</span>
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-2xl text-rose-700">✓</span>
                        </td>
                      </tr>
                      <tr className="border-b border-gray-200">
                        <td className="py-4 px-4 font-semibold">
                          Direct Messaging
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-2xl text-green-600">✓</span>
                        </td>
                        <td className="text-center py-4 px-4 bg-orange-50">
                          <span className="text-2xl text-orange-600">✓</span>
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-2xl text-rose-700">✓</span>
                        </td>
                      </tr>
                      <tr className="border-b border-gray-200 bg-gray-50">
                        <td className="py-4 px-4 font-semibold">
                          Profile Directory
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-2xl text-green-600">✓</span>
                        </td>
                        <td className="text-center py-4 px-4 bg-orange-50">
                          <span className="text-2xl text-orange-600">✓</span>
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-2xl text-rose-700">✓</span>
                        </td>
                      </tr>
                      <tr className="border-b border-gray-200">
                        <td className="py-4 px-4 font-semibold">
                          Priority in Search
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-gray-400">—</span>
                        </td>
                        <td className="text-center py-4 px-4 bg-orange-50">
                          <span className="text-2xl text-orange-600">✓</span>
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-2xl text-rose-700">✓</span>
                        </td>
                      </tr>
                      <tr className="border-b border-gray-200 bg-gray-50">
                        <td className="py-4 px-4 font-semibold">
                          Featured Badge
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-gray-400">—</span>
                        </td>
                        <td className="text-center py-4 px-4 bg-orange-50">
                          <span className="text-2xl text-orange-600">✓</span>
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-2xl text-rose-700">✓</span>
                        </td>
                      </tr>
                      <tr className="border-b border-gray-200">
                        <td className="py-4 px-4 font-semibold">
                          Portfolio Showcase
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-gray-400">—</span>
                        </td>
                        <td className="text-center py-4 px-4 bg-orange-50">
                          <span className="text-2xl text-orange-600">✓</span>
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-2xl text-rose-700">✓</span>
                        </td>
                      </tr>
                      <tr className="border-b border-gray-200 bg-gray-50">
                        <td className="py-4 px-4 font-semibold">
                          Homepage Placement
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-gray-400">—</span>
                        </td>
                        <td className="text-center py-4 px-4 bg-orange-50">
                          <span className="text-gray-400">—</span>
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-2xl text-rose-700">✓</span>
                        </td>
                      </tr>
                      <tr className="bg-gray-50">
                        <td className="py-4 px-4 font-semibold">
                          Account Manager
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-gray-400">—</span>
                        </td>
                        <td className="text-center py-4 px-4 bg-orange-50 rounded-b-xl">
                          <span className="text-gray-400">—</span>
                        </td>
                        <td className="text-center py-4 px-4">
                          <span className="text-2xl text-rose-700">✓</span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="mt-8 text-center">
                  <p className="text-gray-600 text-sm">
                    💡{" "}
                    <span className="font-semibold">
                      Switch categories anytime!
                    </span>{" "}
                    Change your selected categories monthly at no extra cost.
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === "billing" && (
            <div className="bg-white rounded-lg shadow">
              <div className="px-6 py-4 border-b border-gray-200">
                <h2 className="text-lg font-medium text-gray-900">
                  Billing History
                </h2>
                <p className="text-sm text-gray-600">
                  Your recent subscription payments and transactions.
                </p>
              </div>
              <div className="overflow-x-auto">
                {transactions.length > 0 ? (
                  <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Date
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Description
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Category
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Amount
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                      {transactions.map((transaction) => (
                        <tr key={transaction.id}>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {new Date(
                              transaction.createdAt,
                            ).toLocaleDateString()}
                          </td>
                          <td className="px-6 py-4 text-sm text-gray-900">
                            {transaction.description}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {transaction.category}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            ${transaction.amount.toFixed(2)}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <span
                              className={`px-2 py-1 text-xs rounded-full ${
                                transaction.status === "completed"
                                  ? "bg-green-100 text-green-800"
                                  : transaction.status === "failed"
                                    ? "bg-red-100 text-red-800"
                                    : "bg-yellow-100 text-yellow-800"
                              }`}
                            >
                              {transaction.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="px-6 py-12 text-center">
                    <p className="text-gray-500">No billing history found.</p>
                  </div>
                )}
              </div>
            </div>
          )}
          {activeTab === "credits" && (
            <section
              id="credit-wallets"
              className="space-y-6"
              aria-labelledby="contractor-credits-heading"
            >
              <div>
                <h2
                  id="contractor-credits-heading"
                  className="text-2xl font-bold text-gray-900"
                >
                  QuoteXbert Credits
                </h2>
                <p className="mt-2 text-sm text-gray-600">
                  One balance summary across lead, AI and universal credits,
                  with separate source ledgers.
                </p>
              </div>
              {creditLoading && (
                <p
                  role="status"
                  className="rounded-xl border bg-white p-5 text-gray-600"
                >
                  Loading credit balances…
                </p>
              )}
              <article className="rounded-2xl border border-rose-200 bg-rose-50 p-5 shadow-sm">
                <h3 className="text-lg font-bold text-gray-900">
                  Total QuoteXbert Credits
                </h3>
                {unifiedCreditBalance ? (
                  <p className="mt-2 text-3xl font-black text-brand">
                    {unifiedCreditBalance.totalCredits}{" "}
                    <span className="text-base font-semibold">credits</span>
                  </p>
                ) : (
                  <p role="status" className="mt-2 text-sm text-gray-700">
                    The total is unavailable until all three credit balances can
                    be read.
                  </p>
                )}
                <p className="mt-3 text-sm text-gray-700">
                  Lead and AI credit allocations remain separate. Purchased
                  credits are assigned to a lead or AI allocation and can only
                  be spent for that purpose. Subscribed-category leads remain
                  included and are not charged again. Purchases and paid access
                  are not active.
                </p>
              </article>
              <div className="grid gap-5 md:grid-cols-3">
                <CreditWalletCard
                  title="Lead credits"
                  wallet={creditWallets.lead}
                  error={creditErrors.lead}
                  allowLeadRefunds
                />
                <CreditWalletCard
                  title="AI credits"
                  wallet={creditWallets.ai}
                  error={creditErrors.ai}
                />
                <CreditWalletCard
                  title="Universal credits"
                  wallet={creditWallets.universal}
                  error={creditErrors.universal}
                  allowUniversalLeadRefunds
                />
              </div>
              <MonthlyCreditAutoTopUp />
            </section>
          )}
        </div>
      </div>

      {/* ─── Category Picker Modal ───────────────────────────────── */}
      {showCategoryModal &&
        pendingTier &&
        (() => {
          const maxAllowed = pendingTier === "handyman" ? 3 : 6;
          const tierLabel =
            pendingTier === "handyman" ? "Handyman" : "Renovation Xbert";
          const tierColor = pendingTier === "handyman" ? "green" : "orange";

          // Use the 11 simple categories, filtered by search
          const filteredCategories = SIMPLE_CATEGORIES.filter(
            (cat) =>
              !modalSearch ||
              cat.toLowerCase().includes(modalSearch.toLowerCase()),
          );

          return (
            <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm">
              <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden">
                {/* Modal Header */}
                <div
                  className={`px-6 py-5 border-b border-gray-200 bg-gradient-to-r ${
                    tierColor === "green"
                      ? "from-green-500 to-emerald-600"
                      : "from-orange-500 to-rose-600"
                  } text-white`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-xl font-black">
                        Pick Your {maxAllowed} Categories
                      </h2>
                      <p className="text-sm text-white/80 mt-0.5">
                        {tierLabel} Plan — Choose exactly {maxAllowed} job types
                      </p>
                    </div>
                    <button
                      onClick={() => setShowCategoryModal(false)}
                      className="text-white/70 hover:text-white text-3xl leading-none ml-4"
                    >
                      ×
                    </button>
                  </div>

                  {/* Progress bar */}
                  <div className="mt-4 flex items-center gap-3">
                    <div className="flex-1 bg-white/20 rounded-full h-2.5 overflow-hidden">
                      <div
                        className="h-full bg-white rounded-full transition-all duration-300"
                        style={{
                          width: `${(pickedCategories.length / maxAllowed) * 100}%`,
                        }}
                      />
                    </div>
                    <span className="text-sm font-black whitespace-nowrap">
                      {pickedCategories.length} / {maxAllowed} selected
                    </span>
                  </div>
                </div>

                {/* Search */}
                <div className="px-6 py-3 border-b border-gray-100">
                  <input
                    type="text"
                    placeholder="Search categories..."
                    value={modalSearch}
                    onChange={(e) => setModalSearch(e.target.value)}
                    className="w-full px-4 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-rose-400"
                  />
                </div>

                {/* Category grid — 11 simple categories */}
                <div className="flex-1 overflow-y-auto px-6 py-4">
                  <div className="grid grid-cols-2 gap-2.5">
                    {filteredCategories.map((cat) => {
                      const isSelected = pickedCategories.includes(cat);
                      const isDisabled =
                        !isSelected && pickedCategories.length >= maxAllowed;
                      return (
                        <button
                          key={cat}
                          onClick={() => togglePickedCategory(cat, maxAllowed)}
                          disabled={isDisabled}
                          className={`flex items-center gap-3 px-4 py-3 rounded-xl border-2 text-left transition-all text-sm font-semibold ${
                            isSelected
                              ? tierColor === "green"
                                ? "bg-green-50 border-green-500 text-green-800"
                                : "bg-orange-50 border-orange-500 text-orange-800"
                              : isDisabled
                                ? "bg-gray-50 border-gray-200 text-gray-400 cursor-not-allowed"
                                : "bg-white border-gray-200 text-gray-700 hover:border-gray-400 hover:bg-gray-50"
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition-all ${
                              isSelected
                                ? tierColor === "green"
                                  ? "bg-green-500 border-green-500"
                                  : "bg-orange-500 border-orange-500"
                                : "border-gray-300"
                            }`}
                          >
                            {isSelected && (
                              <svg
                                className="w-3 h-3 text-white"
                                fill="currentColor"
                                viewBox="0 0 20 20"
                              >
                                <path
                                  fillRule="evenodd"
                                  d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                                  clipRule="evenodd"
                                />
                              </svg>
                            )}
                          </div>
                          <span className="flex-1">{cat}</span>
                        </button>
                      );
                    })}
                  </div>
                  {filteredCategories.length === 0 && (
                    <p className="text-center text-sm text-gray-400 py-6">
                      No categories match your search
                    </p>
                  )}
                </div>

                {/* Modal Footer */}
                <div className="flex-shrink-0 px-4 sm:px-6 py-4 border-t border-gray-200 bg-gray-50">
                  {pickedCategories.length < maxAllowed && (
                    <p className="text-center text-sm text-gray-500 mb-3">
                      Select {maxAllowed - pickedCategories.length} more to
                      continue
                    </p>
                  )}
                  {FOUNDING_OFFER_ENABLED &&
                    subscriptions.length === 0 &&
                    pendingTier && (
                      <p className="text-center text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg py-2 mb-3">
                        First month $0.99, then{" "}
                        {TIER_REGULAR_PRICE_LABEL[pendingTier]}/month. New
                        contractor offer · Cancel anytime.
                      </p>
                    )}
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setShowCategoryModal(false)}
                      className="flex-shrink-0 px-5 py-3 rounded-xl border-2 border-gray-300 text-gray-700 font-semibold hover:bg-gray-100 transition text-sm"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={() =>
                        handleProceedToCheckout(pendingTier, pickedCategories)
                      }
                      disabled={pickedCategories.length !== maxAllowed}
                      className={`flex-1 py-3 rounded-xl font-black text-white shadow-lg transition-all disabled:opacity-40 disabled:cursor-not-allowed text-sm ${
                        tierColor === "green"
                          ? "bg-gradient-to-r from-green-500 to-emerald-600"
                          : "bg-brand"
                      }`}
                    >
                      Continue to Payment →
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
    </Elements>
  );
}
