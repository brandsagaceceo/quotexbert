"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { resolveAutoPilotMode } from "@/lib/contractor-autopilot/policy";

type AutoPilotDashboardState = {
  featureReady: boolean;
  settings: {
    enabled: boolean;
    autoReplyEnabled: boolean;
  };
  creditStatus: {
    availableCredits: number;
    dailyRemainingCredits: number;
    monthlyRemainingCredits: number;
    canEnable: boolean;
    reason: string | null;
  } | null;
  recentActivity: Array<{
    id: string;
    conversationId: string;
    status: string;
    jobTitle: string;
    handoffReason: string | null;
    createdAt: string;
  }>;
  usage: {
    dailySpentCredits: number | null;
    monthlySpentCredits: number | null;
    lifetimeSpentCredits: number;
    nextAllowanceRefreshAt: string | null;
    purchasedAiBalanceCredits: number;
    universalAiFallbackEnabled: boolean;
    autoPilotUsage: {
      responses: number;
      draftsPrepared: number;
      qualificationConversations: number;
      estimatesPrepared: number;
    } | null;
  } | null;
};

export default function AutoPilotDashboardControl() {
  const [state, setState] = useState<AutoPilotDashboardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadState = async (): Promise<AutoPilotDashboardState> => {
    const [response, usageResponse] = await Promise.all([
      fetch("/api/contractor/autopilot"),
      fetch("/api/contractor/ai-credits"),
    ]);
    const [data, usageData] = await Promise.all([
      response.json(),
      usageResponse.json(),
    ]);
    if (!response.ok) {
      throw new Error(data.error || "AutoPilot status is unavailable.");
    }
    return {
      featureReady: data.enabled === true,
      settings: data.settings,
      creditStatus: data.creditStatus,
      recentActivity: data.recentActivity ?? [],
      usage: usageResponse.ok
        ? {
            dailySpentCredits: usageData.dailySpentCredits ?? null,
            monthlySpentCredits: usageData.monthlySpentCredits ?? null,
            lifetimeSpentCredits: usageData.lifetimeSpentCredits ?? 0,
            nextAllowanceRefreshAt: usageData.nextAllowanceRefreshAt ?? null,
            purchasedAiBalanceCredits: usageData.purchasedAiBalanceCredits ?? 0,
            universalAiFallbackEnabled:
              usageData.universalAiFallbackEnabled === true,
            autoPilotUsage: usageData.autoPilotUsage ?? null,
          }
        : null,
    };
  };

  const refresh = async () => {
    setState(await loadState());
  };

  useEffect(() => {
    let active = true;
    loadState()
      .then((loadedState) => {
        if (!active) return;
        setState(loadedState);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "AutoPilot status is unavailable.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const setMode = async (mode: "off" | "draft_only" | "on") => {
    if (!state || saving) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/contractor/autopilot", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: mode !== "off",
          autoReplyEnabled: mode === "on",
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not update AutoPilot.");
      }
      setState((current) =>
        current
          ? {
              ...current,
              settings: {
                ...current.settings,
                enabled: data.settings.enabled,
                autoReplyEnabled: data.settings.autoReplyEnabled,
              },
            }
          : current,
      );
      await refresh();
    } catch (saveError: unknown) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Could not update AutoPilot.",
      );
    } finally {
      setSaving(false);
    }
  };

  const inProgressCount =
    state?.recentActivity.filter((item) => item.status === "processing")
      .length ?? 0;
  const operational = state?.featureReady === true;
  const mode = state
    ? resolveAutoPilotMode(
        state.settings.enabled,
        state.settings.autoReplyEnabled,
      )
    : "off";
  const canEnable = operational && state?.creditStatus?.canEnable === true;
  const recentReviewActivity = state?.recentActivity
    .filter((item) => item.status === "drafted" || item.status === "handoff")
    .slice(0, 5) ?? [];

  return (
    <section className="mb-6 rounded-xl border border-rose-100 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-gray-900">My QuoteXbert AI</h2>
          <p className="mt-1 text-sm text-gray-600">
            Setup and settings are free. AI replies use eligible credits only
            when an approved operation runs.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`text-sm font-semibold ${
              mode !== "off" ? "text-emerald-700" : "text-slate-600"
            }`}
            aria-live="polite"
          >
            {loading
              ? "Loading status"
              : !operational
                ? "Unavailable"
                : mode === "draft_only"
                  ? "Draft Only"
                  : mode === "on"
                    ? "On"
                    : "Off"}
          </span>
          <label className="sr-only" htmlFor="autopilot-mode">
            AutoPilot mode
          </label>
          <select
            id="autopilot-mode"
            aria-label="AutoPilot mode"
            value={mode}
            disabled={loading || saving || !state}
            onChange={(event) =>
              void setMode(event.target.value as "off" | "draft_only" | "on")
            }
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50"
          >
            <option value="off">Off</option>
            <option value="draft_only" disabled={!canEnable}>
              Draft Only
            </option>
            <option value="on" disabled={!canEnable}>
              On
            </option>
          </select>
        </div>
      </div>

      {state?.creditStatus && (
        <div className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
          <p className="rounded-lg bg-slate-50 p-3">
            <span className="block text-slate-600">Eligible AI credits</span>
            <strong className="mt-1 block text-slate-900">
              {state.creditStatus.availableCredits.toLocaleString()}
            </strong>
          </p>
          <p className="rounded-lg bg-slate-50 p-3">
            <span className="block text-slate-600">Daily budget remaining</span>
            <strong className="mt-1 block text-slate-900">
              {state.creditStatus.dailyRemainingCredits.toLocaleString()}
            </strong>
          </p>
          <p className="rounded-lg bg-slate-50 p-3">
            <span className="block text-slate-600">
              Monthly budget remaining
            </span>
            <strong className="mt-1 block text-slate-900">
              {state.creditStatus.monthlyRemainingCredits.toLocaleString()}
            </strong>
          </p>
        </div>
      )}
      {state?.usage && (
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          <p className="rounded-lg bg-rose-50 p-3">
            <span className="block text-slate-600">AI credits spent today</span>
            <strong className="mt-1 block text-slate-900">
              {state.usage.dailySpentCredits?.toLocaleString() ?? "—"}
            </strong>
          </p>
          <p className="rounded-lg bg-rose-50 p-3">
            <span className="block text-slate-600">
              AI credits spent this month
            </span>
            <strong className="mt-1 block text-slate-900">
              {state.usage.monthlySpentCredits?.toLocaleString() ?? "—"}
            </strong>
          </p>
          <p className="rounded-lg bg-rose-50 p-3">
            <span className="block text-slate-600">
              Lifetime AI credits spent
            </span>
            <strong className="mt-1 block text-slate-900">
              {state.usage.lifetimeSpentCredits.toLocaleString()}
            </strong>
          </p>
          {state.usage.nextAllowanceRefreshAt && (
            <p className="rounded-lg bg-slate-50 p-3">
              <span className="block text-slate-600">
                Next included AI credit refresh
              </span>
              <strong className="mt-1 block text-slate-900">
                {new Date(
                  state.usage.nextAllowanceRefreshAt,
                ).toLocaleDateString("en-CA", {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                  timeZone: "UTC",
                })}
              </strong>
            </p>
          )}
          {state.usage.autoPilotUsage && (
            <>
              <p className="rounded-lg bg-slate-50 p-3">
                AutoPilot replies:{" "}
                <strong>
                  {state.usage.autoPilotUsage.responses.toLocaleString()}
                </strong>
              </p>
              <p className="rounded-lg bg-slate-50 p-3">
                AI replies drafted:{" "}
                <strong>
                  {state.usage.autoPilotUsage.draftsPrepared.toLocaleString()}
                </strong>
              </p>
              <p className="rounded-lg bg-slate-50 p-3">
                Qualification conversations:{" "}
                <strong>
                  {state.usage.autoPilotUsage.qualificationConversations.toLocaleString()}
                </strong>
              </p>
              <p className="rounded-lg bg-slate-50 p-3">
                Estimates prepared:{" "}
                <strong>
                  {state.usage.autoPilotUsage.estimatesPrepared.toLocaleString()}
                </strong>
              </p>
            </>
          )}
          {state.usage.purchasedAiBalanceCredits > 0 &&
            !state.usage.universalAiFallbackEnabled && (
              <p className="sm:col-span-3 text-xs text-slate-600">
                Purchased AI credits are available in your separate wallet but
                cannot fund AI operations until fallback is enabled and
                authorized.
              </p>
            )}
        </div>
      )}

      {state?.settings.enabled && !state?.creditStatus?.canEnable && (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {state.creditStatus?.reason ??
            "AutoPilot cannot currently authorize paid AI operations."}{" "}
          Manual replies remain available.
        </p>
      )}
      {inProgressCount > 0 && (
        <p className="mt-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
          {inProgressCount} operation{inProgressCount === 1 ? "" : "s"}{" "}
          {inProgressCount === 1 ? "is" : "are"} in progress. Changes to
          AutoPilot settings prevent an unfinished response from being sent.
        </p>
      )}
      {recentReviewActivity.length > 0 && (
        <div className="mt-4 rounded-lg bg-slate-50 p-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Recent private drafts and handoffs
          </h3>
          <p className="mt-1 text-xs text-slate-600">
            Recent activity may already have been handled. Open the conversation
            to review it; drafts are not sent from this list.
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {recentReviewActivity.map((item) => {
              const date = typeof item.createdAt === "string" && item.createdAt
                ? new Date(item.createdAt)
                : null;
              const timestamp = date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
              return (
                <li key={item.id}>
                  <Link
                    href={`/conversations?conversationId=${encodeURIComponent(item.conversationId)}`}
                    className="font-semibold text-rose-700 underline"
                  >
                    {item.status === "drafted" ? "Private draft" : "Human handoff"}: {item.jobTitle}
                  </Link>
                  <span className="block text-xs text-slate-600">
                    {timestamp ? <time dateTime={timestamp}>{timestamp.replace("T", " ").replace(/\.\d{3}Z$/, " UTC")}</time> : "Activity time unavailable"}
                  </span>
                  {item.status === "handoff" && item.handoffReason && (
                    <p className="text-xs text-slate-600">{item.handoffReason}</p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <Link
          href="/contractor/settings"
          className="font-semibold text-rose-700 underline"
        >
          Configure AI settings
        </Link>
        <Link
          href="/contractor/subscriptions"
          className="font-semibold text-rose-700 underline"
        >
          View AI credits and history
        </Link>
      </div>
      {saving && (
        <p className="mt-2 text-xs text-slate-500" aria-live="polite">
          Saving AutoPilot status…
        </p>
      )}
    </section>
  );
}
