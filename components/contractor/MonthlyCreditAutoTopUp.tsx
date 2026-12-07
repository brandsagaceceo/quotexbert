"use client";

import { useEffect, useMemo, useState } from "react";

interface CreditPackage {
  priceCad: number;
  credits: number;
}

interface MonthlyTopUp {
  id: string;
  priceCad: number;
  totalCredits: number;
  leadCredits: number;
  aiCredits: number;
  status: string;
  cancelAtPeriodEnd: boolean;
  billingPeriodEnd: string | null;
  lastPaymentFailedAt: string | null;
}

interface TopUpResponse {
  enabled: boolean;
  packages: CreditPackage[];
  topUp: MonthlyTopUp | null;
}

export default function MonthlyCreditAutoTopUp() {
  const [data, setData] = useState<TopUpResponse | null>(null);
  const [priceCad, setPriceCad] = useState("");
  const [leadCredits, setLeadCredits] = useState("");
  const [aiCredits, setAiCredits] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedPackage = useMemo(
    () => data?.packages.find((item) => item.priceCad === Number(priceCad)),
    [data?.packages, priceCad],
  );
  const allocationTotal =
    Number(leadCredits || 0) + Number(aiCredits || 0);
  const allocationValid =
    selectedPackage !== undefined &&
    Number.isSafeInteger(Number(leadCredits)) &&
    Number.isSafeInteger(Number(aiCredits)) &&
    Number(leadCredits) >= 0 &&
    Number(aiCredits) >= 0 &&
    allocationTotal === selectedPackage.credits;

  const loadSchedule = async () => {
    try {
      const response = await fetch(
        "/api/contractor/universal-credit-purchases/auto-top-up",
        { cache: "no-store" },
      );
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "Unable to load monthly top-up settings.");
        return;
      }
      setData(result as TopUpResponse);
    } catch {
      setError("Unable to load monthly top-up settings.");
    }
  };

  useEffect(() => {
    void loadSchedule();
  }, []);

  const startSchedule = async () => {
    if (!selectedPackage || !allocationValid || !consent) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(
        "/api/contractor/universal-credit-purchases/auto-top-up",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            priceCad: selectedPackage.priceCad,
            leadCredits: Number(leadCredits),
            aiCredits: Number(aiCredits),
            consent,
          }),
        },
      );
      const result = await response.json();
      if (!response.ok || !result.checkoutUrl) {
        setError(result.error || "Unable to start monthly top-up checkout.");
        return;
      }
      window.location.assign(result.checkoutUrl);
    } catch {
      setError("Unable to start monthly top-up checkout.");
    } finally {
      setBusy(false);
    }
  };

  const cancelSchedule = async () => {
    if (
      !window.confirm(
        "Cancel recurring credit top-ups at the end of the current billing period?",
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(
        "/api/contractor/universal-credit-purchases/auto-top-up",
        { method: "DELETE" },
      );
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "Unable to cancel monthly top-ups.");
        return;
      }
      setNotice(
        result.canceled
          ? "The pending checkout was canceled."
          : "Top-ups will stop at the end of the current billing period.",
      );
      await loadSchedule();
    } catch {
      setError("Unable to cancel monthly top-ups.");
    } finally {
      setBusy(false);
    }
  };

  const topUp = data?.topUp;

  return (
    <article className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <h3 className="text-lg font-bold text-gray-900">
        Optional monthly automatic top-up
      </h3>
      <p className="mt-2 text-sm text-gray-600">
        This is separate from your subscription. Credits are added only after a
        successful monthly payment, and are split between lead and AI
        allocations.
      </p>
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {topUp ? (
        <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm">
          <p className="font-semibold text-gray-900">
            ${topUp.priceCad} CAD/month · {topUp.totalCredits.toLocaleString()}{" "}
            credits
          </p>
          <p className="mt-1 text-gray-600">
            {topUp.leadCredits.toLocaleString()} lead /{" "}
            {topUp.aiCredits.toLocaleString()} AI allocation · Status:{" "}
            {topUp.status.replace(/_/g, " ")}
          </p>
          {topUp.billingPeriodEnd && !topUp.cancelAtPeriodEnd && (
            <p className="mt-1 text-gray-600">
              Next billing date:{" "}
              {new Date(topUp.billingPeriodEnd).toLocaleDateString()}
            </p>
          )}
          {topUp.lastPaymentFailedAt && (
            <p role="status" className="mt-2 text-rose-700">
              The latest payment failed; no credits were added. Check your
              payment method.
            </p>
          )}
          {topUp.cancelAtPeriodEnd ? (
            <p className="mt-2 text-gray-600">
              Cancellation is scheduled for{" "}
              {topUp.billingPeriodEnd
                ? new Date(topUp.billingPeriodEnd).toLocaleDateString()
                : "the end of this billing period"}
              . No further top-ups will be scheduled after that date.
            </p>
          ) : (
            <button
              type="button"
              onClick={cancelSchedule}
              disabled={busy}
              className="mt-3 rounded-lg border border-rose-300 px-4 py-2 font-semibold text-rose-800 disabled:opacity-50"
            >
              {busy ? "Updating…" : "Cancel monthly top-ups"}
            </button>
          )}
        </div>
      ) : data?.enabled ? (
        <div className="mt-4 space-y-4">
          <label className="block text-sm font-medium text-gray-700">
            Monthly package
            <select
              value={priceCad}
              onChange={(event) => {
                setPriceCad(event.target.value);
                setLeadCredits("");
                setAiCredits("");
              }}
              className="mt-1 block w-full rounded-lg border border-gray-300 p-2"
            >
              <option value="">Select a package</option>
              {data.packages.map((item) => (
                <option key={item.priceCad} value={item.priceCad}>
                  ${item.priceCad} CAD/month · {item.credits.toLocaleString()}{" "}
                  credits
                </option>
              ))}
            </select>
          </label>
          {selectedPackage && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-medium text-gray-700">
                Lead allocation
                <input
                  type="number"
                  min="0"
                  max={selectedPackage.credits}
                  step="1"
                  value={leadCredits}
                  onChange={(event) => setLeadCredits(event.target.value)}
                  className="mt-1 block w-full rounded-lg border border-gray-300 p-2"
                />
              </label>
              <label className="block text-sm font-medium text-gray-700">
                AI allocation
                <input
                  type="number"
                  min="0"
                  max={selectedPackage.credits}
                  step="1"
                  value={aiCredits}
                  onChange={(event) => setAiCredits(event.target.value)}
                  className="mt-1 block w-full rounded-lg border border-gray-300 p-2"
                />
              </label>
            </div>
          )}
          <label className="flex items-start gap-3 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
              className="mt-1"
            />
            <span>
              I authorize a recurring monthly charge of ${priceCad || "—"} CAD
              plus applicable taxes, separate from my subscription. The amount
              and credit allocation will not increase without new consent. I
              can cancel at any time before the next billing date.
            </span>
          </label>
          <p className="text-xs text-gray-600">
            The first charge is collected in Stripe Checkout. Monthly billing
            then follows the checkout date. Your next billing date appears here
            after checkout; Stripe adjusts dates that fall beyond the final day
            of a shorter month.
          </p>
          <button
            type="button"
            onClick={startSchedule}
            disabled={busy || !allocationValid || !consent}
            className="rounded-lg bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            {busy ? "Preparing checkout…" : "Continue to monthly checkout"}
          </button>
        </div>
      ) : data ? (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Monthly top-ups are not available yet. No recurring purchase is
          scheduled, and no charge will be made.
        </p>
      ) : (
        <p role="status" className="mt-4 text-sm text-gray-500">
          Loading monthly top-up settings…
        </p>
      )}
    </article>
  );
}
