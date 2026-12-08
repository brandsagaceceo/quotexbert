import assert from "node:assert/strict";
import {
  DEFAULT_AUTO_PILOT_SETTINGS,
  DEFAULT_AUTO_PILOT_SCHEDULE,
  calculatePreliminaryLaborCostCents,
  getAutoPilotBudgetBlockReason,
  isAutoPilotCategoryEligible,
  isAutoPilotReplySafe,
  isValidAutoPilotTimeZone,
  isWithinAutoPilotBusinessHours,
  parseAutoPilotResponse,
  parseAutoPilotSchedule,
  parseAutoPilotSettingsPatch,
  parseContractorCategories,
  resolveAutoPilotMode,
} from "@/lib/contractor-autopilot/policy";
import {
  isContractorAutoPilotDatabaseReady,
  isContractorAutoPilotEnabled,
} from "@/lib/contractor-autopilot/flags";
import { isAiCreditBalanceAlertsEnabled } from "@/lib/credit-flags";

assert.equal(DEFAULT_AUTO_PILOT_SETTINGS.enabled, false);
assert.equal(DEFAULT_AUTO_PILOT_SETTINGS.allowUniversalCreditFallback, false);
assert.equal(resolveAutoPilotMode(false, false), "off");
assert.equal(resolveAutoPilotMode(false, true), "off");
assert.equal(resolveAutoPilotMode(true, false), "draft_only");
assert.equal(resolveAutoPilotMode(true, true), "on");
assert.equal(DEFAULT_AUTO_PILOT_SETTINGS.notifyLowCreditAt25, true);
assert.equal(DEFAULT_AUTO_PILOT_SETTINGS.notifyLowCreditAt10, true);
assert.equal(DEFAULT_AUTO_PILOT_SETTINGS.notifyLowCreditAtZero, true);
assert.equal(DEFAULT_AUTO_PILOT_SETTINGS.notifyLowCreditEmail, false);
assert.equal(
  getAutoPilotBudgetBlockReason({
    availableCredits: 1,
    dailyRemainingCredits: 1,
    monthlyRemainingCredits: 1,
  }),
  null,
);
assert.equal(
  getAutoPilotBudgetBlockReason({
    availableCredits: 0,
    dailyRemainingCredits: 1,
    monthlyRemainingCredits: 1,
  }),
  "credits",
);
assert.equal(
  getAutoPilotBudgetBlockReason({
    availableCredits: 1,
    dailyRemainingCredits: 0,
    monthlyRemainingCredits: 1,
  }),
  "daily_limit",
);
assert.equal(
  getAutoPilotBudgetBlockReason({
    availableCredits: 1,
    dailyRemainingCredits: 1,
    monthlyRemainingCredits: 0,
  }),
  "monthly_limit",
);
assert.equal(
  isWithinAutoPilotBusinessHours(
    new Date("2026-01-05T15:00:00.000Z"),
    DEFAULT_AUTO_PILOT_SCHEDULE,
    "America/Toronto",
  ),
  true,
);
assert.equal(
  isWithinAutoPilotBusinessHours(
    new Date("2026-01-05T23:00:00.000Z"),
    DEFAULT_AUTO_PILOT_SCHEDULE,
    "America/Toronto",
  ),
  false,
);
assert.equal(isValidAutoPilotTimeZone("America/Toronto"), true);
assert.equal(isValidAutoPilotTimeZone("Not/A_Timezone"), false);
assert.equal(
  parseAutoPilotSchedule({
    ...DEFAULT_AUTO_PILOT_SCHEDULE,
    monday: { enabled: true, start: "17:00", end: "09:00" },
  }),
  null,
);

assert.deepEqual(
  parseAutoPilotSettingsPatch(
    {
      enabled: true,
      responseTone: "friendly",
      timeZone: "America/Vancouver",
      dailyCreditLimit: 500,
      monthlyCreditLimit: null,
      allowUniversalCreditFallback: false,
      notifyLowCreditAt10: false,
      notifyLowCreditEmail: true,
    },
    { daily: 1_000, monthly: 10_000 },
  ),
  {
    data: {
      enabled: true,
      responseTone: "friendly",
      timeZone: "America/Vancouver",
      dailyCreditLimit: 500,
      monthlyCreditLimit: null,
      allowUniversalCreditFallback: false,
      notifyLowCreditAt10: false,
      notifyLowCreditEmail: true,
    },
  },
);
const overLimit = parseAutoPilotSettingsPatch(
  { dailyCreditLimit: 1_001 },
  { daily: 1_000, monthly: 10_000 },
);
assert.ok("error" in overLimit);
if ("error" in overLimit) assert.match(overLimit.error, /dailyCreditLimit/);
assert.equal(
  "error" in
    parseAutoPilotSettingsPatch(
      { allowUniversalCreditFallback: "true" },
      { daily: 1_000, monthly: 10_000 },
    ),
  true,
);
assert.equal(
  "error" in
    parseAutoPilotSettingsPatch(
      { hourlyRateCents: -1 },
      { daily: 1_000, monthly: 10_000 },
    ),
  true,
);
assert.deepEqual(parseContractorCategories('["Plumbing","Electrical",4]'), [
  "Plumbing",
  "Electrical",
]);
assert.deepEqual(parseContractorCategories("not-json"), []);
assert.equal(
  isAutoPilotCategoryEligible("Plumbing", ["Electrical"], "Plumbing"),
  true,
);
assert.equal(
  isAutoPilotCategoryEligible("Roofing", ["Electrical"], "Plumbing"),
  false,
);
assert.equal(calculatePreliminaryLaborCostCents(2.5, 12_500, 35_000), 35_000);
assert.equal(calculatePreliminaryLaborCostCents(2.5, 12_500, null), 31_250);
assert.equal(calculatePreliminaryLaborCostCents(0, 12_500, null), null);
assert.equal(calculatePreliminaryLaborCostCents(1, 0, null), null);
assert.equal(isAutoPilotReplySafe("Thanks for sharing those details."), true);
assert.equal(isAutoPilotReplySafe("Our final quote is CAD 1,200."), false);
assert.equal(isAutoPilotReplySafe("We are licensed and insured."), false);
assert.equal(isAutoPilotReplySafe("We have accepted your project."), false);
assert.equal(isAutoPilotReplySafe("Your appointment is confirmed."), false);
assert.equal(isAutoPilotReplySafe("Contact us at https://example.com"), false);
assert.equal(isAutoPilotReplySafe("Call us at (416) 555-0123"), false);
assert.deepEqual(
  parseAutoPilotResponse(
    {
      reply: "Thanks for your message.",
      qualificationQuestions: ["What material is already on site?"],
      handoffRequired: false,
      quoteDraft: null,
    },
    false,
  ),
  {
    reply: "Thanks for your message.",
    qualificationQuestions: ["What material is already on site?"],
    handoffRequired: false,
    quoteDraft: null,
  },
);
assert.equal(
  parseAutoPilotResponse(
    {
      reply: "Thanks for your message.",
      qualificationQuestions: [],
      handoffRequired: false,
      quoteDraft: {
        scope: "Install new vanity",
        estimatedLaborHours: 2,
        confidence: 0.8,
      },
    },
    false,
  ),
  null,
);
assert.equal(
  parseAutoPilotResponse(
    {
      reply: "Thanks for your message.",
      qualificationQuestions: ["What material is already on site?"],
      handoffRequired: false,
      quoteDraft: null,
    },
    true,
  )?.qualificationQuestions.length,
  1,
);

const flagNames = [
  "CONTRACTOR_AUTOPILOT_ENABLED",
  "CONTRACTOR_AUTOPILOT_DATABASE_READY",
  "CONTRACTOR_AUTOPILOT_DRAFTS_DATABASE_READY",
  "CONTRACTOR_AI_CREDIT_SPENDING_ENABLED",
  "CONTRACTOR_AI_CREDIT_SPENDING_DATABASE_READY",
  "AI_PREPAID_CREDITS_ENABLED",
  "AI_PREPAID_CREDITS_DATABASE_READY",
  "AI_CREDIT_BALANCE_ALERTS_ENABLED",
  "AI_CREDIT_BALANCE_ALERTS_DATABASE_READY",
  "QUOTEXBERT_AI_ENABLED",
] as const;
const originalFlags = new Map(
  flagNames.map((name) => [name, process.env[name]]),
);
try {
  for (const name of flagNames) delete process.env[name];
  assert.equal(isContractorAutoPilotEnabled(), false);
  assert.equal(isContractorAutoPilotDatabaseReady(), false);
  assert.equal(isAiCreditBalanceAlertsEnabled(), false);
  process.env.CONTRACTOR_AUTOPILOT_ENABLED = "true";
  process.env.CONTRACTOR_AUTOPILOT_DATABASE_READY = "true";
  process.env.CONTRACTOR_AI_CREDIT_SPENDING_ENABLED = "true";
  process.env.CONTRACTOR_AI_CREDIT_SPENDING_DATABASE_READY = "true";
  process.env.AI_PREPAID_CREDITS_ENABLED = "true";
  process.env.AI_PREPAID_CREDITS_DATABASE_READY = "true";
  assert.equal(isContractorAutoPilotDatabaseReady(), false);
  assert.equal(isContractorAutoPilotEnabled(), false);
  process.env.CONTRACTOR_AUTOPILOT_DRAFTS_DATABASE_READY = "true";
  assert.equal(isContractorAutoPilotDatabaseReady(), true);
  assert.equal(isAiCreditBalanceAlertsEnabled(), false);
  process.env.QUOTEXBERT_AI_ENABLED = "true";
  assert.equal(isContractorAutoPilotEnabled(), true);
  process.env.AI_CREDIT_BALANCE_ALERTS_ENABLED = "true";
  assert.equal(isAiCreditBalanceAlertsEnabled(), false);
  process.env.AI_CREDIT_BALANCE_ALERTS_DATABASE_READY = "true";
  assert.equal(isAiCreditBalanceAlertsEnabled(), true);
  console.log("Contractor AutoPilot policy tests passed");
} finally {
  for (const name of flagNames) {
    const value = originalFlags.get(name);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}
