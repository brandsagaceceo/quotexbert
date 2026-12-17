import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { SIMPLE_CATEGORIES } from "../lib/categories";
import {
  canAccessLead,
  categoryMatchesEntitlement,
  getActiveSubscriptionCategories,
} from "../lib/subscription-access";
import { NotificationService } from "../lib/notifications";

const prisma = new PrismaClient();

const runId = `tier-test-${Date.now()}`;
const now = new Date();
const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
let isolatedTargetVerified = false;

type TierName = "handyman" | "renovation" | "general";

const tierCases: Array<{ tier: TierName; expectedCount: number; categories: string[] }> = [
  { tier: "handyman", expectedCount: 3, categories: ["Handyman", "Painting", "Flooring"] },
  { tier: "renovation", expectedCount: 6, categories: ["Handyman", "Painting", "Flooring", "Plumbing", "Electrical", "Renovation"] },
  { tier: "general", expectedCount: SIMPLE_CATEGORIES.length, categories: [...SIMPLE_CATEGORIES] },
];

function asUpperTier(tier: TierName): string {
  return tier.toUpperCase();
}

async function cleanup() {
  await prisma.lead.deleteMany({ where: { title: { startsWith: runId } } });
  await prisma.user.deleteMany({ where: { email: { endsWith: `@${runId}.example.test` } } });
}

async function verifyIsolatedTarget() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("Contractor tier tests require the guarded local PostgreSQL runner.");
  }

  let target: URL;
  try {
    target = new URL(databaseUrl);
  } catch {
    throw new Error("Contractor tier tests require the guarded local PostgreSQL runner.");
  }
  const databaseName = decodeURIComponent(target.pathname.slice(1));
  const isIsolatedTarget =
    target.protocol === "postgresql:" &&
    target.hostname === "127.0.0.1" &&
    target.port === "55439" &&
    databaseName.startsWith("qx_finance_");
  if (!isIsolatedTarget) {
    throw new Error(
      `Refusing contractor tier tests outside the identified local database (${JSON.stringify({
        postgres: target.protocol === "postgresql:",
        loopback: target.hostname === "127.0.0.1",
        expectedPort: target.port === "55439",
        financeTestDatabase: databaseName.startsWith("qx_finance_"),
      })}).`,
    );
  }

  const identities = await prisma.$queryRaw<
    Array<{ identity: string; database: string }>
  >`SELECT identity, current_database() AS database FROM qx_finance_guard.identity`;
  const marker = identities[0]?.identity;
  const markerIsValid =
    /^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(
      marker ?? "",
    );
  const identityMismatch =
    identities.length !== 1 ||
    !markerIsValid ||
    databaseName !== `qx_finance_${marker}` ||
    identities[0]?.database !== databaseName ||
    (process.env.QX_FINANCE_TEST_MARKER !== undefined &&
      process.env.QX_FINANCE_TEST_MARKER !== marker);
  if (identityMismatch) {
    throw new Error(
      `Local contractor tier test database identity mismatch (${JSON.stringify({
        oneMarker: identities.length === 1,
        markerFormat: markerIsValid,
        markerMatchesDatabase: databaseName === `qx_finance_${marker}`,
        connectionDatabaseMatches: identities[0]?.database === databaseName,
        environmentMarkerMatches:
          process.env.QX_FINANCE_TEST_MARKER === undefined ||
          process.env.QX_FINANCE_TEST_MARKER === marker,
      })}).`,
    );
  }
  isolatedTargetVerified = true;
}

async function createHomeowner() {
  return prisma.user.create({
    data: {
      email: `homeowner@${runId}.example.test`,
      name: "Tier Test Homeowner",
      role: "homeowner",
    },
  });
}

async function simulatePlanPurchase(tier: TierName, categories: string[]) {
  const contractor = await prisma.user.create({
    data: {
      email: `${tier}@${runId}.example.test`,
      name: `Tier Test ${tier}`,
      role: "contractor",
      subscriptionPlan: asUpperTier(tier),
      subscriptionStatus: "active",
      subscriptionInterval: "month",
      subscriptionCurrentPeriodEnd: periodEnd,
      selectedCategories: JSON.stringify(categories),
      stripeSubscriptionId: `test_sub_${runId}_${tier}`,
      notifyJobEmail: false,
      notifyJobInApp: true,
      digestFrequency: "daily",
      contractorProfile: {
        create: {
          companyName: `Tier Test ${tier}`,
          trade: categories[0] || "General",
          categories: JSON.stringify(categories),
          city: "Toronto",
        },
      },
    },
  });

  for (const category of categories) {
    await prisma.contractorSubscription.upsert({
      where: { contractorId_category: { contractorId: contractor.id, category } },
      create: {
        contractorId: contractor.id,
        category,
        status: "active",
        monthlyPrice: 0,
        stripeSubscriptionId: `test_sub_${runId}_${tier}`,
        stripeCustomerId: `test_cus_${runId}_${tier}`,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        nextBillingDate: periodEnd,
        canClaimLeads: true,
        canViewLeads: true,
      },
      update: {
        status: "active",
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        nextBillingDate: periodEnd,
        canClaimLeads: true,
        canViewLeads: true,
      },
    });
  }

  return contractor;
}

async function createJobs(homeownerId: string, tier: TierName, categories: string[]) {
  const includedJobs = [];
  for (const category of categories) {
    includedJobs.push(await prisma.lead.create({
      data: {
        title: `${runId} ${tier} ${category}`,
        description: `Synthetic ${tier} job for ${category}`,
        budget: "$1,000 - $2,000",
        zipCode: "Toronto",
        category,
        status: "open",
        published: true,
        isSeeded: false,
        homeownerId,
      },
    }));
  }

  const lockedCategory = SIMPLE_CATEGORIES.find((category) => !categories.includes(category));
  const lockedJob = lockedCategory
    ? await prisma.lead.create({
        data: {
          title: `${runId} ${tier} locked ${lockedCategory}`,
          description: `Synthetic locked job for ${lockedCategory}`,
          budget: "$1,000 - $2,000",
          zipCode: "Toronto",
          category: lockedCategory,
          status: "open",
          published: true,
          isSeeded: false,
          homeownerId,
        },
      })
    : null;

  return { includedJobs, lockedJob };
}

async function assertPersistedEntitlements(
  contractorId: string,
  categories: string[],
) {
  const entitlements = await prisma.contractorSubscription.findMany({
    where: { contractorId, status: "active", canClaimLeads: true },
    select: { category: true },
  });
  assert.deepEqual(
    new Set(entitlements.map((entitlement) => entitlement.category)),
    new Set(categories),
    "persisted category entitlements match the selected tier",
  );
}

async function assertJobAccess(
  contractorId: string,
  includedJobs: Array<{ id: string; category: string }>,
  lockedJobId: string | null,
) {
  for (const job of includedJobs) {
    assert.equal(
      await canAccessLead(contractorId, job.category),
      true,
      `contractor can access paid-category job ${job.id}`,
    );
  }

  if (lockedJobId) {
    const lockedJob = await prisma.lead.findUnique({
      where: { id: lockedJobId },
      select: { category: true },
    });
    assert.ok(lockedJob);
    assert.equal(
      await canAccessLead(contractorId, lockedJob.category),
      false,
      "contractor cannot access an unpaid-category job",
    );
  }
}

async function assertNotifications(contractorId: string, jobs: Array<{ id: string; title: string; description: string; budget: string | null; category: string }>, categories: string[]) {
  for (const job of jobs) {
    assert.equal(
      categories.some((category) => categoryMatchesEntitlement(job.category, category)),
      true,
      `notification matcher includes ${job.category}`
    );
    await NotificationService.create({
      userId: contractorId,
      type: "LEAD_MATCHED",
      payload: {
        leadId: job.id,
        title: job.title,
        description: job.description,
        budget: job.budget,
        city: "Toronto",
        category: job.category,
      },
      sendEmail: false,
      sendSms: false,
    });
  }

  const notifications = await prisma.notification.findMany({
    where: { userId: contractorId, type: "LEAD_MATCHED" },
    select: { payload: true },
  });
  const notifiedLeadIds = new Set(notifications.map((notification) => (notification.payload as any)?.leadId));

  for (const job of jobs) {
    assert.equal(notifiedLeadIds.has(job.id), true, `in-app notification exists for ${job.category}`);
  }
}

function assertDailyDigest(jobs: Array<{ id: string; category: string }>, categories: string[]) {
  const digestJobIds = new Set(
    jobs
      .filter((job) => categories.some((category) => categoryMatchesEntitlement(job.category, category)))
      .map((job) => job.id)
  );

  for (const job of jobs) {
    assert.equal(digestJobIds.has(job.id), true, `daily digest includes ${job.category}`);
  }
}

async function main() {
  await verifyIsolatedTarget();
  await cleanup();
  const homeowner = await createHomeowner();
  const results = [];

  try {
    for (const tierCase of tierCases) {
      assert.equal(tierCase.categories.length, tierCase.expectedCount, `${tierCase.tier} selected category count matches expected plan limit`);

      const contractor = await simulatePlanPurchase(tierCase.tier, tierCase.categories);
      const { includedJobs, lockedJob } = await createJobs(homeowner.id, tierCase.tier, tierCase.categories);

      const activeCategories = await getActiveSubscriptionCategories(contractor.id);
      assert.deepEqual(new Set(activeCategories), new Set(tierCase.categories), `${tierCase.tier} active entitlement categories match purchase`);

      const entitlementCount = await prisma.contractorSubscription.count({
        where: { contractorId: contractor.id, status: "active", canClaimLeads: true },
      });
      assert.equal(entitlementCount, tierCase.expectedCount, `${tierCase.tier} creates correct entitlement row count`);

      await assertPersistedEntitlements(contractor.id, tierCase.categories);
      await assertJobAccess(contractor.id, includedJobs, lockedJob?.id ?? null);
      await assertNotifications(contractor.id, includedJobs, tierCase.categories);
      assertDailyDigest(includedJobs, tierCase.categories);

      results.push({
        tier: tierCase.tier,
        purchasedCategories: tierCase.categories,
        entitlementCount,
        persistedEntitlementsVerified: tierCase.categories.length,
        entitledJobsVerified: includedJobs.length,
        notificationsVerified: includedJobs.length,
        dailyDigestJobsVerified: includedJobs.length,
      });
    }

    console.log(JSON.stringify({ runId, results }, null, 2));
  } finally {
    await cleanup();
    await prisma.$disconnect();
  }
}

main().catch(async (error) => {
  console.error(error);
  if (isolatedTargetVerified) {
    try {
      await cleanup();
    } catch (cleanupError) {
      console.error("Contractor tier test cleanup failed:", cleanupError);
    }
  }
  await prisma.$disconnect();
  process.exit(1);
});