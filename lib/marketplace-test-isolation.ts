import type { Prisma } from "@prisma/client";

export const MARKETPLACE_TEST_TITLE_PREFIX = "[QX TEST] ";
const MARKETPLACE_TEST_USER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{11,127}$/;

export type MarketplaceTestLead = {
  homeownerId: string;
  isSeeded: boolean;
  title: string;
};

type MarketplaceTestAccounts = {
  homeownerUserId: string;
  contractorUserId: string;
};

type MarketplaceTestConversation = {
  homeownerId: string;
  contractorId: string;
};

function getConfiguredHomeownerUserId(): string | null {
  const userId = process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID?.trim();
  return userId && MARKETPLACE_TEST_USER_ID_PATTERN.test(userId) ? userId : null;
}

export function getMarketplaceTestAccounts(): MarketplaceTestAccounts | null {
  const homeownerUserId = getConfiguredHomeownerUserId();
  const configuredContractorUserId =
    process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID?.trim();
  const contractorUserId =
    configuredContractorUserId &&
    MARKETPLACE_TEST_USER_ID_PATTERN.test(configuredContractorUserId)
      ? configuredContractorUserId
      : null;

  if (!homeownerUserId || !contractorUserId || homeownerUserId === contractorUserId) {
    return null;
  }

  return { homeownerUserId, contractorUserId };
}

export function hasInvalidMarketplaceTestConfiguration(): boolean {
  const hasConfiguredValue =
    process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID !== undefined ||
    process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID !== undefined;
  return hasConfiguredValue && getMarketplaceTestAccounts() === null;
}

export function isMarketplaceTestHomeowner(userId: string): boolean {
  return getConfiguredHomeownerUserId() === userId;
}

export function isMarketplaceTestContractor(userId: string): boolean {
  const contractorUserId = process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID?.trim();
  return Boolean(
    contractorUserId &&
      MARKETPLACE_TEST_USER_ID_PATTERN.test(contractorUserId) &&
      contractorUserId === userId,
  );
}

export function marketplaceTestJobTitle(title: string, isTestHomeowner: boolean): string {
  if (!isTestHomeowner || title.startsWith(MARKETPLACE_TEST_TITLE_PREFIX)) {
    return title;
  }

  return `${MARKETPLACE_TEST_TITLE_PREFIX}${title}`;
}

export function isMarketplaceTestLead(
  lead: MarketplaceTestLead,
): boolean {
  const homeownerUserId = getConfiguredHomeownerUserId();
  return Boolean(
    homeownerUserId &&
      lead.isSeeded &&
      lead.homeownerId === homeownerUserId &&
      lead.title.startsWith(MARKETPLACE_TEST_TITLE_PREFIX),
  );
}

export function canDiscoverMarketplaceTestLead(
  lead: MarketplaceTestLead,
  userId: string,
): boolean {
  return (
    isMarketplaceTestLead(lead) &&
    getMarketplaceTestAccounts()?.contractorUserId === userId
  );
}

export function canUseMarketplaceTestConversation(
  lead: MarketplaceTestLead,
  conversation: MarketplaceTestConversation,
): boolean {
  const accounts = getMarketplaceTestAccounts();
  return Boolean(
    accounts &&
      isMarketplaceTestLead(lead) &&
      conversation.homeownerId === accounts.homeownerUserId &&
      conversation.contractorId === accounts.contractorUserId,
  );
}

export function marketplaceTestLeadWhereForContractor(
  userId: string,
): Prisma.LeadWhereInput | null {
  const accounts = getMarketplaceTestAccounts();
  if (!accounts || userId !== accounts.contractorUserId) return null;

  return {
    homeownerId: accounts.homeownerUserId,
    isSeeded: true,
    title: { startsWith: MARKETPLACE_TEST_TITLE_PREFIX },
    published: true,
    status: { in: ["open", "reviewing", "claimed"] },
  };
}

export function marketplaceTestLeadWhereForHomeowner(
  userId: string,
): Prisma.LeadWhereInput | null {
  const homeownerUserId = getConfiguredHomeownerUserId();
  if (!homeownerUserId || userId !== homeownerUserId) return null;

  return {
    homeownerId: homeownerUserId,
    isSeeded: true,
    title: { startsWith: MARKETPLACE_TEST_TITLE_PREFIX },
  };
}

export function homeownerLeadVisibilityWhere(
  userId: string,
): Prisma.LeadWhereInput {
  const testLeadWhere = marketplaceTestLeadWhereForHomeowner(userId);
  return testLeadWhere
    ? { OR: [{ isSeeded: false }, testLeadWhere] }
    : { isSeeded: false };
}

export function suppressExternalMarketplaceNotifications(
  lead: Pick<MarketplaceTestLead, "isSeeded">,
): boolean {
  return lead.isSeeded;
}
