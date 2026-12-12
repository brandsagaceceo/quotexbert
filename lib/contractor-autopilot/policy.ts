export const AUTO_PILOT_WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

export type AutoPilotWeekday = (typeof AUTO_PILOT_WEEKDAYS)[number];
export interface AutoPilotBusinessHours {
  enabled: boolean;
  start: string;
  end: string;
}
export type AutoPilotSchedule = Record<
  AutoPilotWeekday,
  AutoPilotBusinessHours
>;

export interface AutoPilotQuoteDraft {
  scope: string;
  estimatedLaborHours: number;
  confidence: number;
}

export interface AutoPilotResponse {
  reply: string;
  qualificationQuestions: string[];
  handoffRequired: boolean;
  quoteDraft: AutoPilotQuoteDraft | null;
}

export type AutoPilotMode = "off" | "draft_only" | "on";

export function resolveAutoPilotMode(
  enabled: boolean,
  autoReplyEnabled: boolean,
): AutoPilotMode {
  if (!enabled) return "off";
  return autoReplyEnabled ? "on" : "draft_only";
}

export function getAutoPilotBudgetBlockReason(input: {
  availableCredits: number;
  dailyRemainingCredits: number;
  monthlyRemainingCredits: number;
}): "credits" | "daily_limit" | "monthly_limit" | null {
  if (
    !Number.isSafeInteger(input.availableCredits) ||
    !Number.isSafeInteger(input.dailyRemainingCredits) ||
    !Number.isSafeInteger(input.monthlyRemainingCredits) ||
    input.availableCredits < 0 ||
    input.dailyRemainingCredits < 0 ||
    input.monthlyRemainingCredits < 0 ||
    input.availableCredits === 0
  ) {
    return "credits";
  }
  if (input.dailyRemainingCredits === 0) return "daily_limit";
  if (input.monthlyRemainingCredits === 0) return "monthly_limit";
  return null;
}

const DEFAULT_WEEKDAY_HOURS: AutoPilotBusinessHours = {
  enabled: true,
  start: "09:00",
  end: "17:00",
};
const DEFAULT_CLOSED_HOURS: AutoPilotBusinessHours = {
  enabled: false,
  start: "09:00",
  end: "17:00",
};

export const DEFAULT_AUTO_PILOT_SCHEDULE: AutoPilotSchedule = {
  monday: { ...DEFAULT_WEEKDAY_HOURS },
  tuesday: { ...DEFAULT_WEEKDAY_HOURS },
  wednesday: { ...DEFAULT_WEEKDAY_HOURS },
  thursday: { ...DEFAULT_WEEKDAY_HOURS },
  friday: { ...DEFAULT_WEEKDAY_HOURS },
  saturday: { ...DEFAULT_CLOSED_HOURS },
  sunday: { ...DEFAULT_CLOSED_HOURS },
};

export const DEFAULT_AUTO_PILOT_SETTINGS = {
  enabled: false,
  autoReplyEnabled: false,
  qualificationQuestionsEnabled: false,
  profileAnswersEnabled: false,
  consultationOffersEnabled: false,
  preliminaryQuoteDraftsEnabled: false,
  responseTone: "professional" as const,
  timeZone: "America/Toronto",
  businessHours: DEFAULT_AUTO_PILOT_SCHEDULE,
  dailyCreditLimit: null,
  monthlyCreditLimit: null,
  allowUniversalCreditFallback: false,
  hourlyRateCents: null,
  minimumCalloutFeeCents: null,
  notifyLowCreditAt25: true,
  notifyLowCreditAt10: true,
  notifyLowCreditAtZero: true,
  notifyLowCreditEmail: false,
};

export interface AutoPilotSettingsPatch {
  enabled?: boolean;
  autoReplyEnabled?: boolean;
  qualificationQuestionsEnabled?: boolean;
  profileAnswersEnabled?: boolean;
  consultationOffersEnabled?: boolean;
  preliminaryQuoteDraftsEnabled?: boolean;
  responseTone?: "professional" | "friendly" | "concise";
  timeZone?: string;
  businessHours?: AutoPilotSchedule;
  dailyCreditLimit?: number | null;
  monthlyCreditLimit?: number | null;
  allowUniversalCreditFallback?: boolean;
  hourlyRateCents?: number | null;
  minimumCalloutFeeCents?: number | null;
  notifyLowCreditAt25?: boolean;
  notifyLowCreditAt10?: boolean;
  notifyLowCreditAtZero?: boolean;
  notifyLowCreditEmail?: boolean;
}

export function parseAutoPilotSchedule(
  value: unknown,
): AutoPilotSchedule | null {
  if (!isRecord(value)) return null;
  const parsed = {} as AutoPilotSchedule;

  for (const day of AUTO_PILOT_WEEKDAYS) {
    const hours = value[day];
    if (
      !isRecord(hours) ||
      typeof hours.enabled !== "boolean" ||
      !isValidClockTime(hours.start) ||
      !isValidClockTime(hours.end) ||
      (hours.enabled && clockMinutes(hours.start) >= clockMinutes(hours.end))
    ) {
      return null;
    }
    parsed[day] = {
      enabled: hours.enabled,
      start: hours.start,
      end: hours.end,
    };
  }
  return parsed;
}

export function isValidAutoPilotTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function isWithinAutoPilotBusinessHours(
  now: Date,
  schedule: AutoPilotSchedule,
  timeZone: string,
): boolean {
  if (!isValidAutoPilotTimeZone(timeZone)) return false;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const localParts = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  const day = localParts.weekday?.toLowerCase() as AutoPilotWeekday | undefined;
  if (!day || !AUTO_PILOT_WEEKDAYS.includes(day)) return false;
  const hours = schedule[day];
  if (!hours.enabled) return false;
  const currentMinutes =
    Number(localParts.hour) * 60 + Number(localParts.minute);
  return (
    currentMinutes >= clockMinutes(hours.start) &&
    currentMinutes < clockMinutes(hours.end)
  );
}

export function parseAutoPilotSettingsPatch(
  value: unknown,
  limits: { daily: number; monthly: number },
): { data: AutoPilotSettingsPatch } | { error: string } {
  if (!isRecord(value)) return { error: "Settings must be an object." };
  const data: AutoPilotSettingsPatch = {};
  const booleanFields = [
    "enabled",
    "autoReplyEnabled",
    "qualificationQuestionsEnabled",
    "profileAnswersEnabled",
    "consultationOffersEnabled",
    "preliminaryQuoteDraftsEnabled",
    "allowUniversalCreditFallback",
    "notifyLowCreditAt25",
    "notifyLowCreditAt10",
    "notifyLowCreditAtZero",
    "notifyLowCreditEmail",
  ] as const;
  for (const field of booleanFields) {
    if (field in value) {
      if (typeof value[field] !== "boolean") {
        return { error: `${field} must be a boolean.` };
      }
      data[field] = value[field];
    }
  }

  if ("responseTone" in value) {
    if (
      value.responseTone !== "professional" &&
      value.responseTone !== "friendly" &&
      value.responseTone !== "concise"
    ) {
      return { error: "Choose a supported response style." };
    }
    data.responseTone = value.responseTone;
  }
  if ("timeZone" in value) {
    if (
      typeof value.timeZone !== "string" ||
      value.timeZone.length > 100 ||
      !isValidAutoPilotTimeZone(value.timeZone)
    ) {
      return { error: "Enter a valid time zone." };
    }
    data.timeZone = value.timeZone;
  }
  if ("businessHours" in value) {
    const businessHours = parseAutoPilotSchedule(value.businessHours);
    if (!businessHours)
      return { error: "Set valid business hours for each day." };
    data.businessHours = businessHours;
  }

  for (const [field, maximum] of [
    ["dailyCreditLimit", limits.daily],
    ["monthlyCreditLimit", limits.monthly],
  ] as const) {
    if (field in value) {
      const requested = value[field];
      if (
        requested !== null &&
        (typeof requested !== "number" ||
          !Number.isSafeInteger(requested) ||
          requested <= 0 ||
          requested > maximum)
      ) {
        return { error: `${field} must be between 1 and ${maximum}.` };
      }
      data[field] = requested;
    }
  }

  for (const field of ["hourlyRateCents", "minimumCalloutFeeCents"] as const) {
    if (field in value) {
      const requested = value[field];
      if (
        requested !== null &&
        (typeof requested !== "number" ||
          !Number.isSafeInteger(requested) ||
          requested < (field === "hourlyRateCents" ? 1 : 0) ||
          requested > 2_147_483_647)
      ) {
        return { error: `${field} must be a valid CAD amount in cents.` };
      }
      data[field] = requested;
    }
  }

  if (Object.keys(data).length === 0 && !("materialRates" in value)) {
    return { error: "No valid AutoPilot settings were provided." };
  }
  return { data };
}

export function parseContractorCategories(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter(
          (category): category is string =>
            typeof category === "string" && category.trim().length > 0,
        )
      : [];
  } catch {
    return [];
  }
}

export function isAutoPilotCategoryEligible(
  jobCategory: string,
  contractorCategories: string[],
  primaryTrade: string,
): boolean {
  const normalize = (value: string) =>
    value
      .trim()
      .toLocaleLowerCase("en-CA")
      .replace(/[^a-z0-9]+/g, "");
  const normalizedJob = normalize(jobCategory);
  if (!normalizedJob) return false;
  return [primaryTrade, ...contractorCategories].some(
    (category) => normalize(category) === normalizedJob,
  );
}

export function calculatePreliminaryLaborCostCents(
  estimatedHours: number,
  hourlyRateCents: number,
  minimumCalloutFeeCents: number | null,
): number | null {
  if (
    !Number.isFinite(estimatedHours) ||
    estimatedHours <= 0 ||
    estimatedHours > 1_000 ||
    !Number.isSafeInteger(hourlyRateCents) ||
    hourlyRateCents <= 0 ||
    (minimumCalloutFeeCents !== null &&
      (!Number.isSafeInteger(minimumCalloutFeeCents) ||
        minimumCalloutFeeCents < 0))
  ) {
    return null;
  }
  const laborCost = Math.ceil(estimatedHours * hourlyRateCents);
  const total = Math.max(minimumCalloutFeeCents ?? 0, laborCost);
  return Number.isSafeInteger(total) && total <= 2_147_483_647 ? total : null;
}

export function isAutoPilotReplySafe(reply: string): boolean {
  return !(
    /(?:\$|CAD\s*)\s?\d[\d,]*(?:\.\d{1,2})?/i.test(reply) ||
    /\b\d[\d,]*(?:\.\d{1,2})?\s*(?:CAD|dollars?)\b/i.test(reply) ||
    /\b(?:we are|we're|i am|i'm)\s+(?:licensed|certified|insured)\b/i.test(
      reply,
    ) ||
    /\b(?:we|i)\s+(?:have\s+)?accepted\s+(?:the|your)\s+(?:job|project|work)\b/i.test(
      reply,
    ) ||
    /\b(?:accepted your job|job is accepted|job has been accepted|appointment is booked|appointment is confirmed|final quote|binding quote)\b/i.test(
      reply,
    ) ||
    /\b(?:\+?1[\s.-]?)?(?:\(?[2-9]\d{2}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/.test(
      reply,
    ) ||
    /\b(?:https?:\/\/|www\.)/i.test(reply) ||
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(reply)
  );
}

export function parseAutoPilotResponse(
  value: unknown,
  allowQuoteDraft: boolean,
): AutoPilotResponse | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.reply !== "string" ||
    !value.reply.trim() ||
    value.reply.length > 2_800 ||
    !Array.isArray(value.qualificationQuestions) ||
    value.qualificationQuestions.length > 3 ||
    !value.qualificationQuestions.every(
      (question) =>
        typeof question === "string" &&
        question.trim().length > 0 &&
        question.length <= 240,
    ) ||
    typeof value.handoffRequired !== "boolean"
  ) {
    return null;
  }

  const qualificationQuestions = value.qualificationQuestions as string[];
  if (value.quoteDraft === null) {
    return {
      reply: value.reply.trim(),
      qualificationQuestions: qualificationQuestions.map((question) =>
        question.trim(),
      ),
      handoffRequired: value.handoffRequired,
      quoteDraft: null,
    };
  }
  if (
    !allowQuoteDraft ||
    !isRecord(value.quoteDraft) ||
    typeof value.quoteDraft.scope !== "string" ||
    !value.quoteDraft.scope.trim() ||
    value.quoteDraft.scope.length > 1_500 ||
    typeof value.quoteDraft.estimatedLaborHours !== "number" ||
    !Number.isFinite(value.quoteDraft.estimatedLaborHours) ||
    value.quoteDraft.estimatedLaborHours <= 0 ||
    value.quoteDraft.estimatedLaborHours > 1_000 ||
    typeof value.quoteDraft.confidence !== "number" ||
    !Number.isFinite(value.quoteDraft.confidence) ||
    value.quoteDraft.confidence < 0 ||
    value.quoteDraft.confidence > 1
  ) {
    return null;
  }
  return {
    reply: value.reply.trim(),
    qualificationQuestions: qualificationQuestions.map((question) =>
      question.trim(),
    ),
    handoffRequired: value.handoffRequired,
    quoteDraft: {
      scope: value.quoteDraft.scope.trim(),
      estimatedLaborHours: value.quoteDraft.estimatedLaborHours,
      confidence: value.quoteDraft.confidence,
    },
  };
}

function isValidClockTime(value: unknown): value is string {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function clockMinutes(value: string): number {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
