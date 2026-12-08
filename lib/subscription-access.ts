import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ALL_CATEGORIES, getCategoryById, normalizeCategory } from "@/lib/categories";
import { canAccessLead as canAccessLeadGod, isGodUser } from "@/lib/god-access";
import { MAX_ACTIVE_QUOTES_PER_JOB, isActiveQuoteStatus } from "@/lib/quote-limits";
import {
  canDiscoverMarketplaceTestLead,
  marketplaceTestLeadWhereForContractor,
} from "@/lib/marketplace-test-isolation";
import {
  isLeadCreditsEnabled,
  isUniversalCreditsEnabled,
} from "@/lib/credit-flags";

const ACCESS_STATUSES = new Set(["active", "trialing"]);

export interface ClaimableCategorySubscription {
  category: string;
  status: string;
  canClaimLeads: boolean;
  currentPeriodEnd: Date | null;
}

export function uniqueNormalizedCategories(categories: Array<string | null | undefined>): string[] {
  return Array.from(
    new Set(
      categories
        .filter((category): category is string => typeof category === "string" && category.trim().length > 0)
        .map((category) => normalizeCategory(category))
    )
  );
}

export function categoryMatchesEntitlement(leadCategory: string, entitlementCategory: string): boolean {
  return normalizeCategory(leadCategory) === normalizeCategory(entitlementCategory);
}

function getCategoryQueryValues(activeCategories: string[]): string[] {
  return Array.from(
    new Set([
      ...activeCategories,
      ...ALL_CATEGORIES
        .filter((category) => activeCategories.includes(normalizeCategory(category.id)))
        .map((category) => category.id),
    ])
  );
}

function hasCurrentAccessWindow(currentPeriodEnd: Date | null, now = Date.now()): boolean {
  return !currentPeriodEnd || currentPeriodEnd.getTime() >= now;
}

function isClaimableSubscription(subscription: ClaimableCategorySubscription, now = Date.now()): boolean {
  return subscription.canClaimLeads && ACCESS_STATUSES.has(subscription.status) && hasCurrentAccessWindow(subscription.currentPeriodEnd, now);
}

export function hasClaimableCategoryEntitlement(
  subscriptions: ClaimableCategorySubscription[],
  leadCategory: string,
  now = Date.now(),
): boolean {
  return subscriptions.some(
    (subscription) =>
      isClaimableSubscription(subscription, now) &&
      categoryMatchesEntitlement(leadCategory, subscription.category),
  );
}

export async function resolveContractorDbId(contractorId: string): Promise<string | null> {
  const user = await prisma.user.findFirst({
    where: { OR: [{ id: contractorId }, { clerkUserId: contractorId }] },
    select: { id: true }
  });

  return user?.id ?? null;
}

/**
 * Check if a contractor has an active subscription for a specific category
 */
export async function hasActiveSubscription(contractorId: string, category: string): Promise<boolean> {
  try {
    const dbContractorId = await resolveContractorDbId(contractorId);
    if (!dbContractorId) return false;

    const subscriptions = await prisma.contractorSubscription.findMany({
      where: { contractorId: dbContractorId },
      select: { category: true, status: true, canClaimLeads: true, currentPeriodEnd: true }
    });

    return hasClaimableCategoryEntitlement(subscriptions, category);
  } catch (error) {
    console.error('Error checking subscription:', error);
    return false;
  }
}

export async function getLeadCreditUnlockedLeadIds(
  contractorId: string,
  leadIds?: string[],
  transaction?: Prisma.TransactionClient,
): Promise<Set<string>> {
  const leadLedgerEnabled = isLeadCreditsEnabled();
  const universalLedgerEnabled = isUniversalCreditsEnabled();
  if (!leadLedgerEnabled && !universalLedgerEnabled) return new Set();
  const dbContractorId = transaction
    ? contractorId
    : await resolveContractorDbId(contractorId);
  if (!dbContractorId) return new Set();
  const db = transaction ?? prisma;
  const unlockedLeadIds = new Set<string>();

  if (leadLedgerEnabled) {
    const wallet = await db.leadCreditWallet.findUnique({
      where: { contractorId: dbContractorId },
      select: { id: true },
    });
    if (wallet) {
      const entries = await db.leadCreditTransaction.findMany({
        where: {
          walletId: wallet.id,
          kind: { in: ["lead_unlock", "refund"] },
          leadId: {
            not: null,
            ...(leadIds ? { in: leadIds } : {}),
          },
        },
        select: {
          id: true,
          leadId: true,
          kind: true,
          refundOfTransactionId: true,
        },
      });
      const refundedTransactionIds = new Set(
        entries.flatMap((entry) =>
          entry.kind === "refund" && entry.refundOfTransactionId
            ? [entry.refundOfTransactionId]
            : [],
        ),
      );
      entries.forEach((entry) => {
        if (
          entry.kind === "lead_unlock" &&
          entry.leadId &&
          !refundedTransactionIds.has(entry.id)
        ) {
          unlockedLeadIds.add(entry.leadId);
        }
      });
    }
  }

  if (universalLedgerEnabled) {
    const wallet = await db.universalCreditWallet.findUnique({
      where: { contractorId: dbContractorId },
      select: { id: true },
    });
    if (wallet) {
      const entries = await db.universalCreditTransaction.findMany({
        where: {
          walletId: wallet.id,
          purpose: "lead",
          kind: { in: ["lead_unlock", "refund"] },
          leadId: {
            not: null,
            ...(leadIds ? { in: leadIds } : {}),
          },
        },
        select: {
          id: true,
          leadId: true,
          kind: true,
          refundOfTransactionId: true,
        },
      });
      const refundedTransactionIds = new Set(
        entries.flatMap((entry) =>
          entry.kind === "refund" && entry.refundOfTransactionId
            ? [entry.refundOfTransactionId]
            : [],
        ),
      );
      entries.forEach((entry) => {
        if (
          entry.kind === "lead_unlock" &&
          entry.leadId &&
          !refundedTransactionIds.has(entry.id)
        ) {
          unlockedLeadIds.add(entry.leadId);
        }
      });
    }
  }

  return unlockedLeadIds;
}

export async function hasLeadCreditUnlock(
  contractorId: string,
  leadId: string,
  transaction?: Prisma.TransactionClient,
): Promise<boolean> {
  return (await getLeadCreditUnlockedLeadIds(contractorId, [leadId], transaction)).has(
    leadId,
  );
}

/**
 * Get all categories that a contractor has active subscriptions for
 */
export async function getActiveSubscriptionCategories(contractorId: string): Promise<string[]> {
  try {
    const dbContractorId = await resolveContractorDbId(contractorId);
    if (!dbContractorId) return [];

    const subscriptions = await prisma.contractorSubscription.findMany({
      where: { contractorId: dbContractorId },
      select: {
        category: true,
        status: true,
        canClaimLeads: true,
        currentPeriodEnd: true
      }
    });

    return uniqueNormalizedCategories(
      subscriptions
        .filter((subscription) => isClaimableSubscription(subscription))
        .map(sub => sub.category)
    );
  } catch (error) {
    console.error('Error fetching active subscriptions:', error);
    throw error;
  }
}

/**
 * Check if a contractor can access a specific lead based on their subscriptions
 */
export async function canAccessLead(contractorId: string, leadCategory: string): Promise<boolean> {
  // Check if user is God user (admin override)
  // Try by DB id first, then by Clerk user id
  let user = await prisma.user.findUnique({
    where: { id: contractorId },
    select: { id: true, email: true }
  });
  
  if (!user) {
    user = await prisma.user.findUnique({
      where: { clerkUserId: contractorId },
      select: { id: true, email: true }
    });
  }
  
  if (canAccessLeadGod(user?.email)) {
    return true; // God users can access ANY lead
  }

  // Use the actual DB id for subscription lookup
  const dbId = user?.id || contractorId;
  return await hasActiveSubscription(dbId, leadCategory);
}

/**
 * Get leads that a contractor can access based on their active subscriptions
 */
export async function getAccessibleLeads(contractorId: string) {
  try {
    const dbContractorId = await resolveContractorDbId(contractorId);
    if (!dbContractorId) return [];

    const activeCategories = await getActiveSubscriptionCategories(dbContractorId);
    const unlockedLeadIds = await getLeadCreditUnlockedLeadIds(dbContractorId);

    if (activeCategories.length === 0 && unlockedLeadIds.size === 0) {
      return [];
    }

    const categoryQueryValues = getCategoryQueryValues(activeCategories);
    const accessFilters = [];
    if (categoryQueryValues.length > 0) {
      accessFilters.push({ category: { in: categoryQueryValues } });
    }
    if (unlockedLeadIds.size > 0) {
      accessFilters.push({ id: { in: Array.from(unlockedLeadIds) } });
    }

    const candidateLeads = await prisma.lead.findMany({
      where: {
        OR: accessFilters,
        status: { in: ['open', 'reviewing', 'claimed'] },
        published: true,    // Only show published leads
        isSeeded: false,    // Never show demo/seed data
      },
      orderBy: { createdAt: 'desc' },
      include: {
        homeowner: {
          select: {
            name: true,
            email: true
          }
        },
        _count: {
          select: {
            applications: true
          }
        },
        quotes: {
          select: {
            contractorId: true,
            status: true,
          },
        },
      }
    });

    return candidateLeads.filter((lead) => {
      const activeQuoteContractorIds = new Set(
        lead.quotes
          .filter((quote) => isActiveQuoteStatus(quote.status))
          .map((quote) => quote.contractorId)
      );
      return (
        activeQuoteContractorIds.size < MAX_ACTIVE_QUOTES_PER_JOB &&
        (activeCategories.includes(normalizeCategory(lead.category)) ||
          unlockedLeadIds.has(lead.id))
      );
    });
  } catch (error) {
    console.error('Error fetching accessible leads:', error);
    return [];
  }
}

export async function getVisibleLeads(contractorId: string) {
  try {
    const dbContractorId = await resolveContractorDbId(contractorId);
    if (!dbContractorId) throw new Error('Contractor record not found');

    const [activeCategories, leads, user] = await Promise.all([
      getActiveSubscriptionCategories(dbContractorId),
      getAllOpenLeads(dbContractorId),
      prisma.user.findUnique({
        where: { id: dbContractorId },
        select: { email: true },
      }),
    ]);

    const hasGodAccess = canAccessLeadGod(user?.email);
    const unlockedLeadIds = await getLeadCreditUnlockedLeadIds(
      dbContractorId,
      leads.map((lead) => lead.id),
    );

    return leads.map((lead) => ({
      ...lead,
      hasAccess:
        canDiscoverMarketplaceTestLead(lead, dbContractorId) ||
        hasGodAccess ||
        unlockedLeadIds.has(lead.id) ||
        activeCategories.includes(normalizeCategory(lead.category)),
    }));
  } catch (error) {
    console.error('Error fetching visible leads:', error);
    throw error;
  }
}

/**
 * Get all open leads regardless of subscription status
 * Contractors can view all leads but only apply to subscribed categories
 */
export async function getAllOpenLeads(contractorId?: string) {
  try {
    const testLeadWhere = contractorId
      ? marketplaceTestLeadWhereForContractor(contractorId)
      : null;
    const leads = await prisma.lead.findMany({
      where: {
        status: { in: ['open', 'reviewing', 'claimed'] },
        published: true,   // Only show published leads
        ...(testLeadWhere
          ? { OR: [{ isSeeded: false }, testLeadWhere] }
          : { isSeeded: false }),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        homeowner: {
          select: {
            name: true,
            email: true
          }
        },
        _count: {
          select: {
            applications: true
          }
        },
        quotes: {
          select: {
            contractorId: true,
            status: true,
          },
        },
      }
    });

    // Only hide a lead once it reaches the active submitted-quote cap.
    const availableLeads = leads.filter((lead) => {
      const activeQuoteContractorIds = new Set(
        lead.quotes
          .filter((quote) => isActiveQuoteStatus(quote.status))
          .map((quote) => quote.contractorId)
      );
      return activeQuoteContractorIds.size < MAX_ACTIVE_QUOTES_PER_JOB;
    });

    return availableLeads;
  } catch (error) {
    console.error('Error fetching all open leads:', error);
    throw error;
  }
}

/**
 * Get subscription summary for a contractor
 */
export async function getSubscriptionSummary(contractorId: string) {
  try {
    const subscriptions = await prisma.contractorSubscription.findMany({
      where: { contractorId },
      select: {
        category: true,
        canClaimLeads: true,
        canViewLeads: true,
        leadsThisMonth: true,
        createdAt: true
      }
    });

    const summary = {
      totalSubscriptions: subscriptions.length,
      activeSubscriptions: subscriptions.filter(sub => sub.canClaimLeads).length,
      totalLeadsThisMonth: subscriptions.reduce((sum, sub) => sum + (sub.leadsThisMonth || 0), 0),
      categories: subscriptions.map(sub => {
        const categoryConfig = getCategoryById(sub.category);
        return {
          category: sub.category,
          name: categoryConfig?.name || sub.category,
          active: sub.canClaimLeads,
          leadsThisMonth: sub.leadsThisMonth || 0,
          price: categoryConfig?.monthlyPrice || 0
        };
      })
    };

    return summary;
  } catch (error) {
    console.error('Error getting subscription summary:', error);
    return {
      totalSubscriptions: 0,
      activeSubscriptions: 0,
      totalLeadsThisMonth: 0,
      categories: []
    };
  }
}