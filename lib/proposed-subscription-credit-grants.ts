import { PROPOSED_CONTRACTOR_PLANS } from "@/lib/proposed-contractor-plans";

export interface PaidSubscriptionCreditGrant {
  contractorId: string;
  planId: string;
  invoiceId: string;
  periodEnd: Date | null;
  leadCredits: number;
  aiCredits: number;
}

export function resolvePaidSubscriptionCreditGrant(
  invoice: {
    id: unknown;
    status: unknown;
    amountPaidCents: unknown;
    currency: unknown;
    billingReason: unknown;
    periodEnd: unknown;
  },
  subscriptionMetadata: Record<string, string | undefined>,
): PaidSubscriptionCreditGrant | null {
  if (
    typeof invoice.id !== "string" ||
    !invoice.id ||
    invoice.status !== "paid" ||
    typeof invoice.amountPaidCents !== "number" ||
    !Number.isSafeInteger(invoice.amountPaidCents) ||
    invoice.amountPaidCents <= 0 ||
    typeof invoice.currency !== "string" ||
    invoice.currency.toLowerCase() !== "cad" ||
    (invoice.billingReason !== "subscription_create" &&
      invoice.billingReason !== "subscription_cycle")
  ) {
    return null;
  }

  const planId = subscriptionMetadata.qxbProposedPlanId;
  const contractorId = subscriptionMetadata.contractorId;
  if (!planId || !contractorId) return null;

  const plan = PROPOSED_CONTRACTOR_PLANS.find(
    (candidate) => candidate.id === planId,
  );
  if (!plan || invoice.amountPaidCents < plan.monthlyPriceCad * 100) {
    return null;
  }

  const parsedPeriodEnd =
    typeof invoice.periodEnd === "number" &&
    Number.isSafeInteger(invoice.periodEnd) &&
    invoice.periodEnd > 0
      ? new Date(invoice.periodEnd * 1000)
      : null;
  const periodEnd =
    parsedPeriodEnd && Number.isFinite(parsedPeriodEnd.getTime())
      ? parsedPeriodEnd
      : null;
  return {
    contractorId,
    planId: plan.id,
    invoiceId: invoice.id,
    periodEnd,
    leadCredits: plan.monthlyLeadCredits,
    aiCredits: plan.monthlyAiCredits,
  };
}
