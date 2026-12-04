"use client";

import { useCallback, useEffect, useState } from "react";

interface RewardSettings {
  enabled: boolean;
  message?: string;
  claimable: {
    dailyActivity: number | null;
    completeProfile: number | null;
  } | null;
  automatic: {
    fastResponse: number | null;
    timelyQuote: number | null;
    homeownerConfirmedCompletion: number | null;
  } | null;
}

export function ContractorRewardsPanel() {
  const [settings, setSettings] = useState<RewardSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setError(null);
    try {
      const response = await fetch("/api/contractor/rewards", {
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || "Unable to load reward details.");
      }
      setSettings(payload as RewardSettings);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load reward details.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const claim = async (type: "daily_activity" | "complete_profile") => {
    setClaiming(type);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/contractor/rewards/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || "Unable to claim this reward.");
      }
      setNotice(
        payload.applied
          ? `${payload.creditsAwarded} promotional lead credits added to your lead wallet.`
          : "This reward has already been claimed or is not available yet.",
      );
      if (payload.applied) {
        window.dispatchEvent(new Event("lead-credit-wallet-updated"));
      }
    } catch (claimError) {
      setError(
        claimError instanceof Error
          ? claimError.message
          : "Unable to claim this reward.",
      );
    } finally {
      setClaiming(null);
    }
  };

  return (
    <section
      className="mb-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm"
      aria-labelledby="contractor-rewards-heading"
    >
      <h2
        id="contractor-rewards-heading"
        className="text-xl font-bold text-gray-900"
      >
        Contractor rewards
      </h2>
      <p className="mt-1 text-sm text-gray-600">
        Earn promotional lead credits for verified activity. Credits stay in your lead wallet.
      </p>

      {error && (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-3 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900" role="status">
          {notice}
        </p>
      )}

      {loading ? (
        <p className="mt-3 text-sm text-gray-500" aria-live="polite">
          Loading rewards…
        </p>
      ) : settings?.enabled && settings.claimable ? (
        settings.claimable.dailyActivity === null &&
        settings.claimable.completeProfile === null ? (
          <p className="mt-3 text-sm text-gray-600">
            Claimable rewards are not configured yet. Automatic rewards use verified account activity only.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {settings.claimable.dailyActivity !== null && (
              <button
                type="button"
                onClick={() => void claim("daily_activity")}
                disabled={claiming !== null}
                className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-left text-sm font-semibold text-rose-950 hover:bg-rose-100 disabled:opacity-50"
              >
                {claiming === "daily_activity" ? "Claiming…" : "Claim today’s activity reward"}
                <span className="mt-1 block text-xs font-normal">
                  {settings.claimable.dailyActivity} promotional lead credits · once per day
                </span>
              </button>
            )}
            {settings.claimable.completeProfile !== null && (
              <button
                type="button"
                onClick={() => void claim("complete_profile")}
                disabled={claiming !== null}
                className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-left text-sm font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50"
              >
                {claiming === "complete_profile" ? "Claiming…" : "Claim complete-profile reward"}
                <span className="mt-1 block text-xs font-normal">
                  {settings.claimable.completeProfile} promotional lead credits · one time
                </span>
              </button>
            )}
          </div>
        )
      ) : (
        <p className="mt-3 text-sm text-gray-600">
          {settings?.message || "Rewards are currently disabled pending approved values and limits."}
        </p>
      )}

      {settings?.enabled &&
        settings.automatic &&
        Object.values(settings.automatic).some((amount) => amount !== null) && (
        <p className="mt-3 text-xs text-gray-500">
          Additional configured rewards are validated automatically for fast job responses, timely quotes, and homeowner-confirmed completion.
        </p>
      )}
    </section>
  );
}
