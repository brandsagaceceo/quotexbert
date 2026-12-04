"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

interface WalletPayload {
  wallet: {
    purchasedBalance: number;
    promotionalBalance: number;
    ledgerEntries: Array<{
      id: string;
      bucket: string;
      amount: number;
      reason: string;
      createdAt: string;
    }>;
    unlocks: Array<{
      id: string;
      creditCost: number;
      status: string;
      createdAt: string;
      lead: { id: string; title: string | null; category: string; status: string } | null;
    }>;
    purchases: Array<{
      id: string;
      credits: number;
      amountCents: number;
      currency: string;
      status: string;
      createdAt: string;
    }>;
  };
  purchaseOptions: {
    enabled: boolean;
    packages: Array<{
      id: string;
      credits: number;
      amountCents: number;
      currency: string;
    }>;
    message?: string;
  };
}

function formatCurrency(amountCents: number, currency: string) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(amountCents / 100);
}

function formatLedgerReason(reason: string) {
  if (reason === "reward_grant") return "Contractor reward";
  if (reason === "failed_action_refund") return "Refunded action";
  return reason.replaceAll("_", " ");
}

export function ContractorLeadCreditWallet() {
  const searchParams = useSearchParams();
  const [data, setData] = useState<WalletPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [buyingPackage, setBuyingPackage] = useState<string | null>(null);

  const loadWallet = useCallback(async (): Promise<WalletPayload | null> => {
    setError(null);
    try {
      const response = await fetch("/api/contractor/credits", {
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || "Unable to load your credit wallet.");
      }
      setData(payload as WalletPayload);
      return payload as WalletPayload;
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load your credit wallet.",
      );
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWallet();
  }, [loadWallet]);

  useEffect(() => {
    const refresh = () => void loadWallet();
    window.addEventListener("lead-credit-wallet-updated", refresh);
    return () =>
      window.removeEventListener("lead-credit-wallet-updated", refresh);
  }, [loadWallet]);

  useEffect(() => {
    const purchaseId = searchParams.get("purchase_id");
    const checkoutResult = searchParams.get("credit_purchase");
    if (!purchaseId || !checkoutResult) return;

    let active = true;
    let attempts = 0;
    const finish = (message: string) => {
      if (!active) return;
      setNotice(message);
      window.history.replaceState({}, "", "/contractor/dashboard#lead-credit-wallet");
    };
    if (checkoutResult === "canceled") {
      void fetch("/api/contractor/credits/checkout/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purchaseId }),
      })
        .then(async (response) => {
          const payload = await response.json();
          if (!response.ok) {
            throw new Error(payload.error || "Could not close the credit checkout.");
          }
          await loadWallet();
          finish("Credit checkout was cancelled; no credits were purchased.");
        })
        .catch((cancelError) => {
          if (active) {
            setError(
              cancelError instanceof Error
                ? cancelError.message
                : "Could not close the credit checkout.",
            );
          }
        });
    } else {
      const checkPayment = async () => {
        attempts += 1;
        const latest = await loadWallet();
        const purchase = latest?.wallet.purchases.find(
          (entry) => entry.id === purchaseId,
        );
        if (purchase?.status === "paid") {
          finish("Payment confirmed; purchased credits are now in your wallet.");
          return;
        }
        if (purchase?.status === "expired" || purchase?.status === "payment_failed") {
          finish("The credit checkout did not complete; no credits were added.");
          return;
        }
        if (attempts >= 10) {
          finish("Payment confirmation is still processing. Refresh the wallet shortly.");
          return;
        }
        if (active) window.setTimeout(checkPayment, 2000);
      };
      void checkPayment();
    }

    return () => {
      active = false;
    };
  }, [loadWallet, searchParams]);

  const buyCredits = async (packageId: string) => {
    setBuyingPackage(packageId);
    setError(null);
    try {
      const response = await fetch("/api/contractor/credits/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ packageId }),
      });
      const payload = await response.json();
      if (!response.ok || typeof payload.url !== "string") {
        throw new Error(payload.error || "Unable to start credit checkout.");
      }
      window.location.assign(payload.url);
    } catch (checkoutError) {
      setError(
        checkoutError instanceof Error
          ? checkoutError.message
          : "Unable to start credit checkout.",
      );
      setBuyingPackage(null);
    }
  };

  return (
    <section
      id="lead-credit-wallet"
      className="mb-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm"
      aria-labelledby="lead-credit-wallet-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="lead-credit-wallet-heading"
            className="text-xl font-bold text-gray-900"
          >
            Lead credit wallet
          </h2>
          <p className="mt-1 text-sm text-gray-600">
            Credits unlock eligible verified leads outside your subscribed trades.
          </p>
        </div>
        <Link
          href="/contractor/jobs"
          className="text-sm font-semibold text-rose-700 hover:text-rose-900"
        >
          Browse jobs
        </Link>
      </div>

      {error && (
        <div
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          role="alert"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadWallet()}
            className="font-semibold underline"
          >
            Retry
          </button>
        </div>
      )}
      {notice && (
        <p
          className="mt-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900"
          role="status"
        >
          {notice}
        </p>
      )}

      {loading ? (
        <p className="mt-4 text-sm text-gray-500" aria-live="polite">
          Loading wallet…
        </p>
      ) : data ? (
        <>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg bg-rose-50 p-4">
              <p className="text-sm font-medium text-rose-900">Purchased credits</p>
              <p className="mt-1 text-2xl font-bold text-rose-950">
                {data.wallet.purchasedBalance}
              </p>
            </div>
            <div className="rounded-lg bg-amber-50 p-4">
              <p className="text-sm font-medium text-amber-900">Promotional credits</p>
              <p className="mt-1 text-2xl font-bold text-amber-950">
                {data.wallet.promotionalBalance}
              </p>
            </div>
          </div>

          <div className="mt-5">
            <h3 className="font-semibold text-gray-900">Buy credits</h3>
            {!data.purchaseOptions.enabled ? (
              <p className="mt-1 text-sm text-gray-600">
                {data.purchaseOptions.message || "Credit purchases are currently disabled."}
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {data.purchaseOptions.packages.map((pack) => (
                  <button
                    key={pack.id}
                    type="button"
                    onClick={() => void buyCredits(pack.id)}
                    disabled={buyingPackage !== null}
                    className="rounded-lg bg-[#800020] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#600018] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {buyingPackage === pack.id
                      ? "Opening checkout…"
                      : `${pack.credits} credits · ${formatCurrency(pack.amountCents, pack.currency)}`}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <div>
              <h3 className="font-semibold text-gray-900">Recent transactions</h3>
              {data.wallet.ledgerEntries.length === 0 ? (
                <p className="mt-2 text-sm text-gray-500">No credit transactions yet.</p>
              ) : (
                <ul className="mt-2 divide-y divide-gray-100">
                  {data.wallet.ledgerEntries.slice(0, 8).map((entry) => (
                    <li
                      key={entry.id}
                      className="flex items-center justify-between gap-3 py-2 text-sm"
                    >
                      <span className="capitalize text-gray-700">
                        {formatLedgerReason(entry.reason)} · {entry.bucket}
                      </span>
                      <span className="font-semibold tabular-nums text-gray-900">
                        {entry.amount > 0 ? "+" : ""}
                        {entry.amount}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="font-semibold text-gray-900">Lead unlocks</h3>
              {data.wallet.unlocks.length === 0 ? (
                <p className="mt-2 text-sm text-gray-500">No leads unlocked yet.</p>
              ) : (
                <ul className="mt-2 divide-y divide-gray-100">
                  {data.wallet.unlocks.slice(0, 8).map((unlock) => (
                    <li key={unlock.id} className="flex justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0 truncate text-gray-700">
                        {unlock.lead?.title || unlock.lead?.category || "Lead"}
                        <span className="ml-2 text-xs capitalize text-gray-500">
                          {unlock.status}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold text-gray-900">
                        {unlock.status === "refunded" ? "Refunded" : `${unlock.creditCost} credits`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {data.wallet.purchases.length > 0 && (
            <div className="mt-5">
              <h3 className="font-semibold text-gray-900">Credit purchases</h3>
              <ul className="mt-2 divide-y divide-gray-100">
                {data.wallet.purchases.slice(0, 5).map((purchase) => (
                  <li
                    key={purchase.id}
                    className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2 text-sm"
                  >
                    <span className="text-gray-700">
                      {purchase.credits} credits ·{" "}
                      {formatCurrency(purchase.amountCents, purchase.currency)}
                    </span>
                    <span className="capitalize text-gray-500">{purchase.status}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
