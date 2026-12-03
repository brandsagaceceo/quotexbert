"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { getCategoryById } from "@/lib/categories";

interface TradeOption {
  category: string;
  monthlyAmountCents: number;
  currency: string;
}

interface CatalogResponse {
  enabled: boolean;
  trialDays: number;
  subscribedCategories: string[];
  categories: TradeOption[];
  message?: string;
}

function formatCurrency(amountCents: number, currency: string) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(amountCents / 100);
}

export function NewContractorTradeSubscriptions() {
  const searchParams = useSearchParams();
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadCatalog = async () => {
      try {
        const response = await fetch("/api/subscriptions/trade-catalog", {
          cache: "no-store",
        });
        const payload = await response.json();
        if (!response.ok) {
          throw new Error(payload.error || "Unable to load trade pricing.");
        }
        if (active) setCatalog(payload as CatalogResponse);
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Unable to load trade pricing.",
          );
        }
      }
    };
    void loadCatalog();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (searchParams.get("trade_cancelled") === "true") {
      const attemptId = searchParams.get("trade_attempt_id");
      if (!attemptId) {
        setNotice("Checkout was cancelled. No subscription was started.");
        return;
      }
      void fetch("/api/subscriptions/trade-checkout/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attemptId }),
      })
        .then(async (response) => {
          const payload = await response.json();
          if (!response.ok) {
            throw new Error(payload.error || "Could not close the checkout session.");
          }
          setNotice("Checkout was cancelled. No subscription was started.");
          window.history.replaceState({}, "", "/contractor/subscriptions");
        })
        .catch((cancelError) => {
          setError(
            cancelError instanceof Error
              ? cancelError.message
              : "Could not close the checkout session.",
          );
        });
      return;
    }
    if (searchParams.get("trade_success") !== "true") return;

    let active = true;
    let attempts = 0;
    const checkSubscription = async () => {
      attempts += 1;
      try {
        const response = await fetch("/api/subscriptions", { cache: "no-store" });
        const payload = await response.json();
        const subscription = payload?.subscriptions?.find(
          (entry: { status?: string }) =>
            entry.status === "trialing" || entry.status === "active",
        );
        if (active && subscription) {
          setNotice("Your trade subscription and trial are active.");
          window.history.replaceState({}, "", "/contractor/subscriptions");
          return;
        }
      } catch (checkError) {
        console.error("Could not confirm trade subscription:", checkError);
      }
      if (active && attempts >= 15) {
        setNotice(
          "Checkout completed. Subscription activation is still processing; refresh this page shortly.",
        );
        return;
      }
      if (active) window.setTimeout(checkSubscription, 2000);
    };
    void checkSubscription();
    return () => {
      active = false;
    };
  }, [searchParams]);

  const startCheckout = async (category: string) => {
    setSubmitting(category);
    setError(null);
    try {
      const response = await fetch("/api/subscriptions/trade-checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ category }),
      });
      const payload = await response.json();
      if (!response.ok || typeof payload.url !== "string") {
        throw new Error(payload.error || "Unable to start trade checkout.");
      }
      window.location.assign(payload.url);
    } catch (checkoutError) {
      setError(
        checkoutError instanceof Error
          ? checkoutError.message
          : "Unable to start trade checkout.",
      );
      setSubmitting(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <section className="rounded-2xl border border-rose-100 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-sm font-bold uppercase tracking-wide text-rose-800">
          New contractor plans
        </p>
        <h1 className="mt-2 text-3xl font-black text-gray-900">
          Subscribe by trade
        </h1>
        <p className="mt-3 max-w-3xl text-gray-600">
          Each trade has its own monthly subscription. Eligible leads in a subscribed trade
          are included; verified leads in other trades can be unlocked with lead credits.
        </p>
        <p className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-950">
          {catalog?.trialDays
            ? `New contractors receive a ${catalog.trialDays}-day trial. Additional trade subscriptions start at the configured monthly price shown below. Stripe displays renewal terms before checkout.`
            : "Each additional trade is billed at the configured monthly price shown below. Stripe displays renewal terms before checkout."}
        </p>

        {notice && (
          <p className="mt-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
            {error}
          </p>
        )}

        {!catalog && !error ? (
          <p className="mt-6 text-sm text-gray-500" aria-live="polite">
            Loading current trade pricing…
          </p>
        ) : catalog?.enabled ? (
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {catalog.categories.map((option) => (
              <article
                key={option.category}
                className="rounded-xl border border-gray-200 p-4"
              >
                <h2 className="font-bold text-gray-900">
                  {getCategoryById(option.category)?.name || option.category}
                </h2>
                <p className="mt-2 text-xl font-black text-[#800020]">
                  {formatCurrency(option.monthlyAmountCents, option.currency)}
                  <span className="text-sm font-medium text-gray-600"> / month</span>
                </p>
                <button
                  type="button"
                  onClick={() => void startCheckout(option.category)}
                  disabled={
                    submitting !== null ||
                    catalog.subscribedCategories.includes(option.category)
                  }
                  className="mt-4 w-full rounded-lg bg-[#800020] px-4 py-2 text-sm font-bold text-white hover:bg-[#600018] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {catalog.subscribedCategories.includes(option.category)
                    ? "Already subscribed"
                    : submitting === option.category
                    ? "Opening secure checkout…"
                    : catalog.trialDays > 0
                      ? `Start ${catalog.trialDays}-day trial`
                      : "Subscribe to this trade"}
                </button>
              </article>
            ))}
          </div>
        ) : (
          <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <h2 className="font-semibold text-amber-950">
              New subscription checkout is not available yet
            </h2>
            <p className="mt-1 text-sm text-amber-900">
              {catalog?.message ||
                "Per-trade prices and activation approval are pending. No legacy bundle or unapproved price is offered here."}
            </p>
          </div>
        )}

        <div className="mt-6 border-t border-gray-100 pt-4 text-sm text-gray-600">
          <p>Promotional credits, if approved, are separate from purchased credits and cannot be used for AI actions.</p>
          <p className="mt-1">Prices are verified from the Stripe catalog; no prices are created by this page.</p>
        </div>
      </section>
    </div>
  );
}
