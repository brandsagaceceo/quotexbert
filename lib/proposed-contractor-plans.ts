import { CATEGORY_GROUPS } from "@/lib/categories";

export interface ProposedContractorPlan {
  id: string;
  name: string;
  monthlyPriceCad: number;
  monthlyLeadCredits: number;
  monthlyAiCredits: number;
  categoryGroupIds: readonly string[];
}

export const PROPOSED_CONTRACTOR_PLANS = [
  {
    id: "basic-services",
    name: "Basic Services",
    monthlyPriceCad: 79,
    monthlyLeadCredits: 10_000,
    monthlyAiCredits: 500,
    categoryGroupIds: ["appliances", "electrical-smart-home"],
  },
  {
    id: "property-maintenance",
    name: "Property Maintenance",
    monthlyPriceCad: 99,
    monthlyLeadCredits: 12_500,
    monthlyAiCredits: 750,
    categoryGroupIds: ["cleaning-maintenance", "exterior-landscaping"],
  },
  {
    id: "handyman-repairs",
    name: "Handyman & Repairs",
    monthlyPriceCad: 149,
    monthlyLeadCredits: 19_000,
    monthlyAiCredits: 1_000,
    categoryGroupIds: ["handyman-small-jobs", "home-safety-inspection"],
  },
  {
    id: "finishing-trades",
    name: "Finishing Trades",
    monthlyPriceCad: 199,
    monthlyLeadCredits: 25_000,
    monthlyAiCredits: 1_250,
    categoryGroupIds: ["construction-renovation"],
  },
  {
    id: "skilled-renovation-trades",
    name: "Skilled Renovation Trades",
    monthlyPriceCad: 249,
    monthlyLeadCredits: 31_500,
    monthlyAiCredits: 1_500,
    categoryGroupIds: ["construction-renovation", "plumbing"],
  },
  {
    id: "professional-construction",
    name: "Professional Construction",
    monthlyPriceCad: 299,
    monthlyLeadCredits: 37_500,
    monthlyAiCredits: 1_750,
    categoryGroupIds: ["electrical-smart-home", "hvac", "plumbing"],
  },
  {
    id: "high-value-specialized-trades",
    name: "High-Value Specialized Trades",
    monthlyPriceCad: 349,
    monthlyLeadCredits: 44_000,
    monthlyAiCredits: 2_000,
    categoryGroupIds: ["home-safety-inspection", "specialty-custom"],
  },
  {
    id: "renovation-specialists",
    name: "Renovation Specialists",
    monthlyPriceCad: 399,
    monthlyLeadCredits: 50_000,
    monthlyAiCredits: 2_500,
    categoryGroupIds: ["construction-renovation"],
  },
  {
    id: "major-renovations",
    name: "Major Renovations",
    monthlyPriceCad: 499,
    monthlyLeadCredits: 62_500,
    monthlyAiCredits: 3_000,
    categoryGroupIds: ["construction-renovation", "hvac"],
  },
  {
    id: "general-contracting",
    name: "General Contracting",
    monthlyPriceCad: 599,
    monthlyLeadCredits: 75_000,
    monthlyAiCredits: 3_500,
    categoryGroupIds: [
      "appliances",
      "cleaning-maintenance",
      "construction-renovation",
      "electrical-smart-home",
      "hvac",
      "plumbing",
      "exterior-landscaping",
      "handyman-small-jobs",
      "home-safety-inspection",
      "specialty-custom",
      "moving-hauling",
    ],
  },
  {
    id: "large-scale-construction",
    name: "Large-Scale Construction",
    monthlyPriceCad: 799,
    monthlyLeadCredits: 100_000,
    monthlyAiCredits: 4_500,
    categoryGroupIds: ["construction-renovation", "moving-hauling", "specialty-custom"],
  },
] as const satisfies readonly ProposedContractorPlan[];

export const PROPOSED_TRIAL = {
  durationDays: 7,
  leadCredits: 3_000,
  aiCredits: 500,
} as const;

export function isAutomaticTrialBusinessVerificationAvailable(): boolean {
  // Keep this closed until verified business identity, uniqueness, and legacy trial reconciliation exist.
  return false;
}

export function hasExactProposedTrialDuration(
  trialStartSeconds: number,
  trialEndSeconds: number,
): boolean {
  return (
    Number.isSafeInteger(trialStartSeconds) &&
    Number.isSafeInteger(trialEndSeconds) &&
    trialEndSeconds - trialStartSeconds === PROPOSED_TRIAL.durationDays * 86400
  );
}

export const PROPOSED_UNIVERSAL_CREDIT_PACKAGES = [
  { priceCad: 25, credits: 2_500 },
  { priceCad: 50, credits: 5_000 },
  { priceCad: 100, credits: 10_000 },
  { priceCad: 250, credits: 25_000 },
  { priceCad: 500, credits: 50_000 },
] as const;

export const QUOTEXBERT_CREDITS_PER_CAD = 100;

export function getProposedPlanCategoryIds(planId: string): string[] {
  const plan = PROPOSED_CONTRACTOR_PLANS.find(
    (candidate) => candidate.id === planId,
  );
  if (!plan) return [];

  const categoryGroupIds = new Set<string>(plan.categoryGroupIds);
  return CATEGORY_GROUPS.filter((group) => categoryGroupIds.has(group.id))
    .flatMap((group) => group.categories.map((category) => category.id));
}
