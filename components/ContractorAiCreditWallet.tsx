"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

interface AiWalletPayload {
  wallet: {
    balance: number;
    ledgerEntries: Array<{
      id: string;
      amount: number;
      reason: string;
      action: string | null;
      createdAt: string;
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
  usage: {
    enabled: boolean;
    costs: Record<string, number>;
    dailyLimit: number | null;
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

export function ContractorAiCreditWallet() {
  const searchParams = useSearchParams();
  const [data, setData] = useState<AiWalletPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [buyingPackage, setBuyingPackage] = useState<string | null>(null);

  const loadWallet = useCallback(async () => {
    setError(null);
    try {
      const response = await fetch("/api/contractor/ai-credits", {
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || "Unable to load your AI credit wallet.");
      }
      setData(payload as AiWalletPayload);
      return payload as AiWalletPayload;
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load your AI credit wallet.",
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
    window.addEventListener("ai-credit-wallet-updated", refresh);
    return () => window.removeEventListener("ai-credit-wallet-updated", refresh);
  }, [loadWallet]);

  useEffect(() => {
    const purchaseId = searchParams.get("purchase_id");
    const result = searchParams.get("ai_credit_purchase");
    if (!purchaseId || !result) return;

    let active = true;
    let attempts = 0;
    const finish = (message: string) => {
      if (!active) return;
      setNotice(message);
      window.history.replaceState({}, "", "/contractor/dashboard#ai-credit-wallet");
    };

    if (result === "canceled") {
      void fetch("/api/contractor/ai-credits/checkout/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purchaseId }),
      })
        .then(async (response) => {
          const payload = await response.json();
          if (!response.ok) {
            throw new Error(payload.error || "Could not close the AI credit checkout.");
          }
          await loadWallet();
          finish("AI credit checkout was cancelled; no credits were purchased.");
        })
        .catch((cancelError) => {
          if (active) {
            setError(
              cancelError instanceof Error
                ? cancelError.message
                : "Could not close the AI credit checkout.",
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
          finish("Payment confirmed; purchased AI credits are now in your wallet.");
          return;
        }
        if (purchase?.status === "expired" || purchase?.status === "payment_failed") {
          finish("The checkout did not complete; no AI credits were added.");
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
      const response = await fetch("/api/contractor/ai-credits/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ packageId }),
      });
      const payload = await response.json();
      if (!response.ok || typeof payload.url !== "string") {
        throw new Error(payload.error || "Unable to start AI credit checkout.");
      }
      window.location.assign(payload.url);
    } catch (checkoutError) {
      setError(
        checkoutError instanceof Error
          ? checkoutError.message
          : "Unable to start AI credit checkout.",
      );
      setBuyingPackage(null);
    }
  };

  const assistantCost = data?.usage.costs.contractor_assistant;

  return (
    <section
      id="ai-credit-wallet"
      className="mb-6 rounded-xl border border-sky-200 bg-white p-5 shadow-sm"
      aria-labelledby="ai-credit-wallet-heading"
    >
      <div>
        <h2
          id="ai-credit-wallet-heading"
          className="text-xl font-bold text-gray-900"
        >
          Separate AI credit wallet
        </h2>
        <p className="mt-1 text-sm text-gray-600">
          AI credits pay only for approved AI actions. They never unlock leads and do not renew monthly.
        </p>
      </div>

      {error && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => void loadWallet()} className="font-semibold underline">
            Retry
          </button>
        </div>
      )}
      {notice && (
        <p className="mt-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900" role="status">
          {notice}
        </p>
      )}

      {loading ? (
        <p className="mt-4 text-sm text-gray-500" aria-live="polite">
          Loading AI wallet…
        </p>
      ) : data ? (
        <>
          <div className="mt-4 rounded-lg bg-sky-50 p-4">
            <p className="text-sm font-medium text-sky-950">Available AI credits</p>
            <p className="mt-1 text-2xl font-bold text-sky-950">{data.wallet.balance}</p>
          </div>

          <div className="mt-5">
            <h3 className="font-semibold text-gray-900">AI action costs</h3>
            {data.usage.enabled ? (
              <>
                <ul className="mt-2 grid grid-cols-1 gap-2 text-sm text-gray-700 sm:grid-cols-2">
                  {Object.entries(data.usage.costs).map(([action, cost]) => (
                    <li key={action} className="rounded-lg bg-gray-50 px-3 py-2">
                      {action.replaceAll("_", " ")} · {cost} credits per action
                    </li>
                  ))}
                </ul>
                {data.usage.dailyLimit !== null && (
                  <p className="mt-2 text-xs text-gray-500">
                    Daily spending cap: {data.usage.dailyLimit} credits. Costs are shown before each action.
                  </p>
                )}
              </>
            ) : (
              <p className="mt-1 text-sm text-gray-600">
                Paid AI actions are disabled until pricing, spending limits, and activation are approved.
              </p>
            )}
            {data.usage.enabled && assistantCost !== undefined && (
              <p className="mt-2 text-sm font-medium text-sky-900">
                The QuoteXbert assistant uses {assistantCost} AI credits per contractor response.
              </p>
            )}
          </div>

          <div className="mt-5">
            <h3 className="font-semibold text-gray-900">Buy AI credits</h3>
            {!data.purchaseOptions.enabled ? (
              <p className="mt-1 text-sm text-gray-600">
                {data.purchaseOptions.message || "AI credit purchases are currently disabled."}
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {data.purchaseOptions.packages.map((pack) => (
                  <button
                    key={pack.id}
                    type="button"
                    onClick={() => void buyCredits(pack.id)}
                    disabled={buyingPackage !== null}
                    className="rounded-lg bg-sky-800 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-sky-900 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {buyingPackage === pack.id
                      ? "Opening checkout…"
                      : `${pack.credits} AI credits · ${formatCurrency(pack.amountCents, pack.currency)}`}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <div>
              <h3 className="font-semibold text-gray-900">AI usage history</h3>
              {data.wallet.ledgerEntries.length === 0 ? (
                <p className="mt-2 text-sm text-gray-500">No AI credit activity yet.</p>
              ) : (
                <ul className="mt-2 divide-y divide-gray-100">
                  {data.wallet.ledgerEntries.slice(0, 8).map((entry) => (
                    <li key={entry.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span className="capitalize text-gray-700">
                        {entry.action?.replaceAll("_", " ") || entry.reason.replaceAll("_", " ")}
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
              <h3 className="font-semibold text-gray-900">AI credit purchases</h3>
              {data.wallet.purchases.length === 0 ? (
                <p className="mt-2 text-sm text-gray-500">No purchases yet.</p>
              ) : (
                <ul className="mt-2 divide-y divide-gray-100">
                  {data.wallet.purchases.slice(0, 5).map((purchase) => (
                    <li key={purchase.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2 text-sm">
                      <span className="text-gray-700">
                        {purchase.credits} credits · {formatCurrency(purchase.amountCents, purchase.currency)}
                      </span>
                      <span className="capitalize text-gray-500">{purchase.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
