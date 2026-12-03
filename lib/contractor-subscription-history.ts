import { prisma } from "@/lib/prisma";

export interface ContractorSubscriptionHistoryRow {
  billingModel: string;
  category: string;
  status: string;
}

export function classifyContractorSubscriptionHistory(
  subscriptions: ContractorSubscriptionHistoryRow[],
  user: { stripeSubscriptionId: string | null; subscriptionStatus: string | null } | null,
) {
  const hasLegacyHistory =
    Boolean(user?.stripeSubscriptionId) ||
    Boolean(user?.subscriptionStatus) ||
    subscriptions.some((subscription) => subscription.billingModel !== "per_trade");
  return {
    hasAnyHistory:
      subscriptions.length > 0 ||
      Boolean(user?.stripeSubscriptionId) ||
      Boolean(user?.subscriptionStatus),
    hasLegacyHistory,
    tradeSubscriptions: subscriptions.filter(
      (subscription) => subscription.billingModel === "per_trade",
    ),
  };
}

export async function getContractorSubscriptionHistory(contractorId: string) {
  const [subscriptions, user] = await Promise.all([
    prisma.contractorSubscription.findMany({
      where: { contractorId },
      select: { billingModel: true, category: true, status: true },
    }),
    prisma.user.findUnique({
      where: { id: contractorId },
      select: { stripeSubscriptionId: true, subscriptionStatus: true },
    }),
  ]);
  return classifyContractorSubscriptionHistory(subscriptions, user);
}
