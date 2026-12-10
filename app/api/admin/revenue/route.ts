import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import {
  isAdminCreditAdjustmentsEnabled,
  isAiCreditBalanceAlertsEnabled,
  isAiPrepaidCreditsEnabled,
  isContractorAiCreditSpendingEnabled,
  isContractorMonthlyCreditTopUpsEnabled,
  isContractorTrialsEnabled,
  isLeadCreditRefundsEnabled,
  isLeadCreditUnlocksEnabled,
  isLeadCreditsEnabled,
  isProposedSubscriptionsEnabled,
  isStripeCreditReversalReviewEnabled,
  isSubscriptionCreditGrantsEnabled,
  isUniversalCreditPurchasesEnabled,
  isUniversalCreditsEnabled,
  isUniversalAiCreditFallbackEnabled,
  isUniversalLeadCreditRefundsEnabled,
} from "@/lib/credit-flags";
import {
  isAutomaticTrialBusinessVerificationAvailable,
  PROPOSED_CONTRACTOR_PLANS,
} from "@/lib/proposed-contractor-plans";
import { CATEGORY_GROUPS } from "@/lib/categories";
import { isFoundingOfferEnabled } from "@/lib/founding-contractor-config";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await resolveSeoAdmin())) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  const [invoicesResult, purchasesResult] = await Promise.allSettled([
    prisma.transaction.findMany({
      where: { type: "subscription_payment", status: "completed", stripeInvoiceId: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, amount: true, stripeInvoiceId: true, createdAt: true },
    }),
    isUniversalCreditsEnabled()
      ? prisma.universalCreditTransaction.findMany({
          where: { kind: "purchase", purpose: "lead" },
          orderBy: { createdAt: "desc" },
          take: 20,
          select: { id: true, creditsDelta: true, purchaseId: true, createdAt: true },
        })
      : Promise.resolve(null),
  ]);
  if (invoicesResult.status === "rejected") {
    console.error("[Revenue centre] Unable to load subscription records", invoicesResult.reason);
  }
  if (purchasesResult.status === "rejected") {
    console.error("[Revenue centre] Unable to load lead credit purchases", purchasesResult.reason);
  }

  return NextResponse.json({
    flags: [
      { label: "Lead credits", enabled: isLeadCreditsEnabled() },
      { label: "Lead unlocks", enabled: isLeadCreditUnlocksEnabled() },
      { label: "Lead refund reviews", enabled: isLeadCreditRefundsEnabled() },
      { label: "Universal lead refunds", enabled: isUniversalLeadCreditRefundsEnabled() },
      { label: "AI prepaid credits", enabled: isAiPrepaidCreditsEnabled() },
      { label: "AI credit spending", enabled: isContractorAiCreditSpendingEnabled() },
      { label: "AI credit balance alerts", enabled: isAiCreditBalanceAlertsEnabled() },
      { label: "Universal credits", enabled: isUniversalCreditsEnabled() },
      { label: "Universal AI credit fallback", enabled: isUniversalAiCreditFallbackEnabled() },
      { label: "Credit purchases", enabled: isUniversalCreditPurchasesEnabled() },
      { label: "Administrative adjustments", enabled: isAdminCreditAdjustmentsEnabled() },
      { label: "Subscription credit grants", enabled: isSubscriptionCreditGrantsEnabled() },
      { label: "Contractor trials", enabled: isContractorTrialsEnabled() },
      { label: "Proposed subscriptions", enabled: isProposedSubscriptionsEnabled() },
      { label: "Trial business verification", enabled: isAutomaticTrialBusinessVerificationAvailable() },
      { label: "Monthly top-ups", enabled: isContractorMonthlyCreditTopUpsEnabled() },
      { label: "Payment reversal review", enabled: isStripeCreditReversalReviewEnabled() },
      { label: "Existing founding offer flag", enabled: isFoundingOfferEnabled() },
    ],
    plans: PROPOSED_CONTRACTOR_PLANS.map((plan) => ({
      id: plan.id,
      name: plan.name,
      categoryGroupIds: plan.categoryGroupIds,
      monthlyLeadCredits: plan.monthlyLeadCredits,
      monthlyAiCredits: plan.monthlyAiCredits,
    })),
    categories: CATEGORY_GROUPS.map((group) => ({
      id: group.id,
      name: group.name,
      categories: group.categories.map((category) => ({ id: category.id, name: category.name })),
    })),
    invoiceRecords: invoicesResult.status === "fulfilled" ? invoicesResult.value : null,
    invoiceError: invoicesResult.status === "rejected" ? "Subscription records are unavailable." : null,
    leadPurchaseRecords: purchasesResult.status === "fulfilled" ? purchasesResult.value : null,
    leadPurchaseError: purchasesResult.status === "rejected"
      ? "Lead-credit purchase records are unavailable."
      : !isUniversalCreditsEnabled() ? "Universal-credit records are not enabled in this environment." : null,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
