"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { resolveAutoPilotMode } from "@/lib/contractor-autopilot/policy";

const DAYS = [
  ["monday", "Monday"],
  ["tuesday", "Tuesday"],
  ["wednesday", "Wednesday"],
  ["thursday", "Thursday"],
  ["friday", "Friday"],
  ["saturday", "Saturday"],
  ["sunday", "Sunday"],
] as const;

type BusinessHours = {
  enabled: boolean;
  start: string;
  end: string;
};
type Schedule = Record<(typeof DAYS)[number][0], BusinessHours>;
type AutoPilotSettings = {
  enabled: boolean;
  autoReplyEnabled: boolean;
  qualificationQuestionsEnabled: boolean;
  profileAnswersEnabled: boolean;
  consultationOffersEnabled: boolean;
  preliminaryQuoteDraftsEnabled: boolean;
  responseTone: "professional" | "friendly" | "concise";
  timeZone: string;
  businessHours: Schedule;
  dailyCreditLimit: number | null;
  monthlyCreditLimit: number | null;
  allowUniversalCreditFallback: boolean;
  hourlyRateCents: number | null;
  minimumCalloutFeeCents: number | null;
  notifyLowCreditAt25: boolean;
  notifyLowCreditAt10: boolean;
  notifyLowCreditAtZero: boolean;
  notifyLowCreditEmail: boolean;
};
type Activity = {
  id: string;
  conversationId: string;
  jobTitle: string;
  status: string;
  handoffReason: string | null;
  draftContent: string | null;
  creditsCharged: number;
  createdAt: string;
};
type MaterialRateDraft = {
  id?: string;
  label: string;
  unit: string;
  unitPrice: string;
};
type ServiceProfile = {
  companyName: string;
  trade: string;
  city: string | null;
  serviceRadiusKm: number;
  categories: string[];
} | null;

function cadInput(cents: number | null): string {
  return cents === null ? "" : (cents / 100).toFixed(2);
}

function creditsInput(value: number | null): string {
  return value === null ? "" : String(value);
}

function parseCad(value: string): number | null {
  if (!value.trim()) return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 21_474_836.47) {
    throw new Error("Enter a valid CAD amount.");
  }
  const cents = Math.round(amount * 100);
  if (!Number.isSafeInteger(cents))
    throw new Error("Enter a valid CAD amount.");
  return cents;
}

function parseCreditLimit(value: string): number | null {
  if (!value.trim()) return null;
  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit <= 0) {
    throw new Error("Credit spending limits must be positive whole numbers.");
  }
  return limit;
}

function Toggle(props: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-start justify-between gap-4 py-3">
      <span>
        <span className="block font-medium text-slate-900">{props.label}</span>
        <span className="mt-1 block text-sm text-slate-600">
          {props.description}
        </span>
      </span>
      <input
        aria-label={props.label}
        type="checkbox"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.target.checked)}
        className="mt-1 h-5 w-5 accent-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
      />
    </label>
  );
}

export default function AutoPilotSettingsPanel() {
  const [settings, setSettings] = useState<AutoPilotSettings | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [serviceProfile, setServiceProfile] = useState<ServiceProfile>(null);
  const [hourlyRate, setHourlyRate] = useState("");
  const [minimumCallout, setMinimumCallout] = useState("");
  const [dailyLimit, setDailyLimit] = useState("");
  const [monthlyLimit, setMonthlyLimit] = useState("");
  const [materialRates, setMaterialRates] = useState<MaterialRateDraft[]>([]);
  const [materialRatesAvailable, setMaterialRatesAvailable] = useState(false);
  const [featureReady, setFeatureReady] = useState(false);
  const [consultationOffersAvailable, setConsultationOffersAvailable] =
    useState(false);
  const [estimateApprovalsAvailable, setEstimateApprovalsAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/contractor/autopilot")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Settings unavailable.");
        if (!active) return;
        setSettings(data.settings as AutoPilotSettings);
        setActivity(data.recentActivity ?? []);
        setServiceProfile(data.serviceProfile ?? null);
        setMaterialRatesAvailable(data.materialRatesAvailable === true);
        setMaterialRates(
          (data.materialRates ?? []).map(
            (rate: {
              id: string;
              label: string;
              unit: string;
              unitPriceCents: number;
            }) => ({
              id: rate.id,
              label: rate.label,
              unit: rate.unit,
              unitPrice: cadInput(rate.unitPriceCents),
            }),
          ),
        );
        setFeatureReady(data.enabled === true);
        setConsultationOffersAvailable(
          data.consultationOffersAvailable === true,
        );
        setEstimateApprovalsAvailable(data.estimateApprovalsAvailable === true);
        setHourlyRate(cadInput(data.settings.hourlyRateCents));
        setMinimumCallout(cadInput(data.settings.minimumCalloutFeeCents));
        setDailyLimit(creditsInput(data.settings.dailyCreditLimit));
        setMonthlyLimit(creditsInput(data.settings.monthlyCreditLimit));
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Settings unavailable.",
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

  const update = <K extends keyof AutoPilotSettings>(
    key: K,
    value: AutoPilotSettings[K],
  ) => {
    setSettings((current) =>
      current ? { ...current, [key]: value } : current,
    );
    setSaved(false);
  };

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const body = {
        ...settings,
        hourlyRateCents: parseCad(hourlyRate),
        minimumCalloutFeeCents: parseCad(minimumCallout),
        dailyCreditLimit: parseCreditLimit(dailyLimit),
        monthlyCreditLimit: parseCreditLimit(monthlyLimit),
        ...(materialRatesAvailable
          ? {
              materialRates: materialRates.map((rate) => {
                const unitPriceCents = parseCad(rate.unitPrice);
                if (
                  !rate.label.trim() ||
                  !rate.unit.trim() ||
                  unitPriceCents === null ||
                  unitPriceCents > 1_000_000_000
                ) {
                  throw new Error(
                    "Enter a material name, unit, and valid CAD unit price.",
                  );
                }
                return {
                  ...(rate.id ? { id: rate.id } : {}),
                  label: rate.label.trim(),
                  unit: rate.unit.trim(),
                  unitPriceCents,
                };
              }),
            }
          : {}),
      };
      const response = await fetch("/api/contractor/autopilot", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Could not save AutoPilot settings.");
      }
      setSettings((current) =>
        current ? { ...current, ...result.settings } : result.settings,
      );
      setSaved(true);
    } catch (saveError: unknown) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Could not save AutoPilot settings.",
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <p className="text-sm text-slate-600">Loading AutoPilot controls…</p>
      </section>
    );
  }

  if (!settings) {
    return (
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-5">
        <h2 className="font-bold text-slate-900">Contractor AutoPilot</h2>
        <p className="mt-2 text-sm text-slate-700">
          AutoPilot controls are unavailable until its database and AI-credit
          prerequisites are configured. Automation remains off.
        </p>
        {error && <p className="mt-2 text-sm text-amber-900">{error}</p>}
      </section>
    );
  }

  return (
    <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900">
          Contractor AutoPilot
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Optional replies to new homeowner messages inside QuoteXbert. It
          cannot accept work, confirm bookings, send final prices, or contact
          people outside the existing conversation.
        </p>
      </div>

      {!featureReady && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          AI automation is not available in this environment. Preferences can be
          saved, but AutoPilot cannot be enabled until all approved server gates
          and usage controls are ready.
        </div>
      )}
      <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
        <p>
          Service scope uses your existing contractor profile
          {serviceProfile
            ? `: ${serviceProfile.categories.join(", ") || serviceProfile.trade}, ${
                serviceProfile.city || "service area not set"
              } (${serviceProfile.serviceRadiusKm} km radius).`
            : " and is unavailable until your profile is complete."}
        </p>
        <div className="mt-2 flex gap-4">
          <Link
            href="/profile?tab=categories"
            className="font-medium text-rose-700 underline"
          >
            Manage service categories
          </Link>
          <Link href="/profile" className="font-medium text-rose-700 underline">
            Manage service area
          </Link>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}
      {saved && (
        <p className="text-sm font-medium text-emerald-700">Settings saved.</p>
      )}

      <div className="divide-y divide-slate-100">
        <label className="block py-3 text-sm font-medium text-slate-800">
          AutoPilot mode
          <select
            value={resolveAutoPilotMode(
              settings.enabled,
              settings.autoReplyEnabled,
            )}
            onChange={(event) => {
              const mode = event.target.value;
              update("enabled", mode !== "off");
              update("autoReplyEnabled", mode === "on");
            }}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2.5"
          >
            <option value="off">Off — no AI response processing</option>
            <option value="draft_only">
              Draft Only — prepare private replies for my review
            </option>
            <option value="on">On — send permitted routine replies</option>
          </select>
          <span className="mt-1 block font-normal text-slate-600">
            Draft generation uses eligible AI credits. Drafts remain private
            until you review, edit and send them.
          </span>
        </label>
        <Toggle
          label="Ask qualification questions"
          description="Ask up to three relevant questions about project scope."
          checked={settings.qualificationQuestionsEnabled}
          onChange={(value) => update("qualificationQuestionsEnabled", value)}
        />
        <Toggle
          label="Answer from my contractor profile"
          description="Use your approved company description, trade, categories, and service area."
          checked={settings.profileAnswersEnabled}
          onChange={(value) => update("profileAnswersEnabled", value)}
        />
        <Toggle
          label="Offer to discuss a consultation"
          description="Invite the homeowner to request a time; AutoPilot will never book or confirm an appointment."
          checked={settings.consultationOffersEnabled}
          onChange={(value) => update("consultationOffersEnabled", value)}
        />
        <Toggle
          label="Request approval for preliminary estimates"
          description="When available, AutoPilot can prepare an approval request. No estimate credits are reserved and no draft is generated until you approve the maximum charge."
          checked={settings.preliminaryQuoteDraftsEnabled}
          onChange={(value) => update("preliminaryQuoteDraftsEnabled", value)}
          disabled={!estimateApprovalsAvailable && !settings.preliminaryQuoteDraftsEnabled}
        />
        <Toggle
          label="Allow purchased universal credits for AI"
          description="Use purchased universal credits only after eligible AI credits are exhausted. This consent is separate from the global billing gate."
          checked={settings.allowUniversalCreditFallback}
          onChange={(value) => update("allowUniversalCreditFallback", value)}
        />
        <Toggle
          label="Alert me at 25% included AI credits"
          description="Send a private in-app reminder and, if enabled in your notification preferences, an email."
          checked={settings.notifyLowCreditAt25}
          onChange={(value) => update("notifyLowCreditAt25", value)}
        />
        <Toggle
          label="Alert me at 10% included AI credits"
          description="This reminder is sent once per allowance period."
          checked={settings.notifyLowCreditAt10}
          onChange={(value) => update("notifyLowCreditAt10", value)}
        />
        <Toggle
          label="Alert me when included AI credits are exhausted"
          description="Explains when eligible paid AI operations may pause; no automatic purchase is made."
          checked={settings.notifyLowCreditAtZero}
          onChange={(value) => update("notifyLowCreditAtZero", value)}
        />
        <Toggle
          label="Email me low-credit reminders"
          description="Email reminders are off until you opt in here and enable QuoteXbert message email notifications."
          checked={settings.notifyLowCreditEmail}
          onChange={(value) => update("notifyLowCreditEmail", value)}
        />
      </div>
      {settings.consultationOffersEnabled && !consultationOffersAvailable && (
        <p className="text-sm text-amber-800">
          Consultation offers will remain inactive until the existing
          appointment feature is configured.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-slate-800">
          Reply style
          <select
            value={settings.responseTone}
            onChange={(event) =>
              update(
                "responseTone",
                event.target.value as AutoPilotSettings["responseTone"],
              )
            }
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2.5"
          >
            <option value="professional">Professional</option>
            <option value="friendly">Friendly</option>
            <option value="concise">Concise</option>
          </select>
        </label>
        <label className="text-sm font-medium text-slate-800">
          Time zone
          <input
            value={settings.timeZone}
            onChange={(event) => update("timeZone", event.target.value)}
            maxLength={100}
            className="mt-1 block w-full rounded-lg border border-slate-300 p-2.5"
            placeholder="America/Toronto"
          />
        </label>
      </div>

      <div>
        <h3 className="font-semibold text-slate-900">Business hours</h3>
        <div className="mt-2 space-y-2">
          {DAYS.map(([day, label]) => {
            const hours = settings.businessHours[day];
            return (
              <div
                key={day}
                className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-2"
              >
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={hours.enabled}
                    onChange={(event) =>
                      update("businessHours", {
                        ...settings.businessHours,
                        [day]: { ...hours, enabled: event.target.checked },
                      })
                    }
                    className="h-4 w-4 accent-rose-700"
                  />
                  {label}
                </label>
                <input
                  type="time"
                  value={hours.start}
                  disabled={!hours.enabled}
                  onChange={(event) =>
                    update("businessHours", {
                      ...settings.businessHours,
                      [day]: { ...hours, start: event.target.value },
                    })
                  }
                  className="rounded-md border border-slate-300 p-1.5 text-sm disabled:opacity-50"
                  aria-label={`${label} start time`}
                />
                <span className="text-sm text-slate-500">to</span>
                <input
                  type="time"
                  value={hours.end}
                  disabled={!hours.enabled}
                  onChange={(event) =>
                    update("businessHours", {
                      ...settings.businessHours,
                      [day]: { ...hours, end: event.target.value },
                    })
                  }
                  className="rounded-md border border-slate-300 p-1.5 text-sm disabled:opacity-50"
                  aria-label={`${label} end time`}
                />
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-slate-800">
          Daily AI credit limit
          <input
            type="number"
            min={1}
            step={1}
            value={dailyLimit}
            onChange={(event) => setDailyLimit(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 p-2.5"
            placeholder="Use approved global limit"
          />
        </label>
        <label className="text-sm font-medium text-slate-800">
          Monthly AI credit limit
          <input
            type="number"
            min={1}
            step={1}
            value={monthlyLimit}
            onChange={(event) => setMonthlyLimit(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 p-2.5"
            placeholder="Use approved global limit"
          />
        </label>
        <label className="text-sm font-medium text-slate-800">
          Preliminary labor rate (CAD/hour)
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={hourlyRate}
            onChange={(event) => setHourlyRate(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 p-2.5"
            placeholder="Optional"
          />
        </label>
        <label className="text-sm font-medium text-slate-800">
          Minimum callout fee (CAD)
          <input
            type="number"
            min="0"
            step="0.01"
            value={minimumCallout}
            onChange={(event) => setMinimumCallout(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 p-2.5"
            placeholder="Optional"
          />
        </label>
      </div>

      {materialRatesAvailable && (
        <div className="space-y-3 rounded-lg border border-slate-200 p-4">
          <div>
            <h3 className="font-semibold text-slate-900">
              Configured material prices
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Save customer-facing CAD unit prices for free. They are used only
              in manual planning or an AI estimate you explicitly approve; no
              tax, markup, purchase or expense is added automatically.
            </p>
          </div>
          {materialRates.map((rate, index) => (
            <div
              key={rate.id ?? `new-${index}`}
              className="grid gap-3 sm:grid-cols-[1fr_0.7fr_0.8fr_auto]"
            >
              <label className="text-sm font-medium text-slate-800">
                Material
                <input
                  value={rate.label}
                  maxLength={100}
                  onChange={(event) =>
                    setMaterialRates((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, label: event.target.value }
                          : item,
                      ),
                    )
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 p-2.5"
                  placeholder="Drywall"
                />
              </label>
              <label className="text-sm font-medium text-slate-800">
                Unit
                <input
                  value={rate.unit}
                  maxLength={32}
                  onChange={(event) =>
                    setMaterialRates((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, unit: event.target.value }
                          : item,
                      ),
                    )
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 p-2.5"
                  placeholder="sheet"
                />
              </label>
              <label className="text-sm font-medium text-slate-800">
                Price (CAD/unit)
                <input
                  inputMode="decimal"
                  value={rate.unitPrice}
                  onChange={(event) =>
                    setMaterialRates((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, unitPrice: event.target.value }
                          : item,
                      ),
                    )
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 p-2.5"
                  placeholder="0.00"
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  setMaterialRates((current) =>
                    current.filter((_, itemIndex) => itemIndex !== index),
                  )
                }
                className="self-end rounded-md border border-slate-300 px-3 py-2.5 text-sm font-medium text-slate-700"
                aria-label={`Remove ${rate.label || "material"} rate`}
              >
                Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            disabled={materialRates.length >= 50}
            onClick={() =>
              setMaterialRates((current) => [
                ...current,
                { label: "", unit: "", unitPrice: "" },
              ])
            }
            className="rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
          >
            Add material rate
          </button>
          <p className="text-xs text-slate-500">
            Up to 50 rates. Saving changes invalidates pending estimate approvals
            so they cannot use stale prices.
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="rounded-lg bg-rose-700 px-4 py-2.5 font-semibold text-white disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save AutoPilot settings"}
        </button>
        <Link
          href="/contractor/quotes"
          className="text-sm font-medium text-rose-700 underline"
        >
          Review quote drafts
        </Link>
        <Link
          href="/contractor/subscriptions"
          className="text-sm font-medium text-rose-700 underline"
        >
          View AI balance and usage
        </Link>
      </div>

      <div className="border-t border-slate-100 pt-4">
        <h3 className="font-semibold text-slate-900">
          Recent AutoPilot activity
        </h3>
        {activity.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600">
            No AutoPilot conversations yet.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100">
            {activity.map((item) => (
              <li key={item.id} className="py-3">
                <Link
                  href={`/messages/${item.conversationId}`}
                  className="font-medium text-rose-700 underline"
                >
                  {item.jobTitle || "Project conversation"}
                </Link>
                <p className="mt-1 text-sm text-slate-600">
                  {item.status === "replied"
                    ? "Reply sent"
                    : item.status === "drafted"
                      ? "Private reply draft ready"
                      : item.status === "processing"
                        ? "Response in progress; settings are checked again before sending"
                        : item.status === "handoff"
                          ? "Human review requested"
                          : "Operation stopped"}
                  {item.creditsCharged > 0
                    ? ` · ${item.creditsCharged.toLocaleString()} AI credits`
                    : ""}
                  {" · "}
                  {new Date(item.createdAt).toLocaleString()}
                </p>
                {item.handoffReason && (
                  <p className="mt-1 text-sm text-slate-600">
                    {item.handoffReason}
                  </p>
                )}
                {item.status === "drafted" && item.draftContent && (
                  <p className="mt-1 whitespace-pre-wrap rounded-md bg-amber-50 p-2 text-sm text-slate-700">
                    {item.draftContent}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
