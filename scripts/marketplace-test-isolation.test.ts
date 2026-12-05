import assert from "node:assert/strict";
import fs from "node:fs";
import {
  canDiscoverMarketplaceTestLead,
  canUseMarketplaceTestConversation,
  getMarketplaceTestAccounts,
  hasInvalidMarketplaceTestConfiguration,
  isMarketplaceTestContractor,
  homeownerLeadVisibilityWhere,
  isMarketplaceTestLead,
  MARKETPLACE_TEST_TITLE_PREFIX,
  marketplaceTestJobTitle,
  marketplaceTestLeadWhereForContractor,
  marketplaceTestLeadWhereForHomeowner,
  suppressExternalMarketplaceNotifications,
} from "../lib/marketplace-test-isolation";

const ownerEnv = process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID;
const contractorEnv = process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID;

try {
  process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID = "test-homeowner-db-id";
  process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID = "test-contractor-db-id";

  const testLead = {
    homeownerId: "test-homeowner-db-id",
    isSeeded: true,
    title: `${MARKETPLACE_TEST_TITLE_PREFIX}Synthetic kitchen renovation`,
  };

  assert.equal(isMarketplaceTestLead(testLead), true);
  assert.equal(
    isMarketplaceTestLead({ ...testLead, homeownerId: "other-homeowner" }),
    false,
  );
  assert.equal(isMarketplaceTestLead({ ...testLead, isSeeded: false }), false);
  assert.equal(
    isMarketplaceTestLead({ ...testLead, title: "Synthetic kitchen renovation" }),
    false,
  );

  assert.equal(canDiscoverMarketplaceTestLead(testLead, "test-contractor-db-id"), true);
  assert.equal(canDiscoverMarketplaceTestLead(testLead, "ordinary-contractor"), false);
  assert.equal(canDiscoverMarketplaceTestLead(testLead, "test-homeowner-db-id"), false);
  assert.equal(getMarketplaceTestAccounts()?.homeownerUserId, "test-homeowner-db-id");
  assert.equal(getMarketplaceTestAccounts()?.contractorUserId, "test-contractor-db-id");
  assert.equal(hasInvalidMarketplaceTestConfiguration(), false);
  assert.equal(isMarketplaceTestContractor("test-contractor-db-id"), true);

  const testConversation = {
    homeownerId: "test-homeowner-db-id",
    contractorId: "test-contractor-db-id",
  };
  assert.equal(canUseMarketplaceTestConversation(testLead, testConversation), true);
  assert.equal(
    canUseMarketplaceTestConversation(testLead, {
      ...testConversation,
      contractorId: "ordinary-contractor",
    }),
    false,
  );
  assert.equal(
    canUseMarketplaceTestConversation(testLead, {
      ...testConversation,
      homeownerId: "ordinary-homeowner",
    }),
    false,
  );

  assert.equal(
    marketplaceTestLeadWhereForContractor("ordinary-contractor"),
    null,
  );
  assert.deepEqual(
    marketplaceTestLeadWhereForContractor("test-contractor-db-id"),
    {
      homeownerId: "test-homeowner-db-id",
      isSeeded: true,
      title: { startsWith: MARKETPLACE_TEST_TITLE_PREFIX },
      published: true,
      status: { in: ["open", "reviewing", "claimed"] },
    },
  );
  assert.equal(marketplaceTestLeadWhereForHomeowner("ordinary-homeowner"), null);
  assert.deepEqual(homeownerLeadVisibilityWhere("ordinary-homeowner"), {
    isSeeded: false,
  });
  assert.equal(
    Array.isArray(homeownerLeadVisibilityWhere("test-homeowner-db-id").OR),
    true,
  );
  assert.equal(
    marketplaceTestJobTitle("Kitchen renovation", true),
    `${MARKETPLACE_TEST_TITLE_PREFIX}Kitchen renovation`,
  );
  assert.equal(
    suppressExternalMarketplaceNotifications(testLead),
    true,
  );

  delete process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID;
  assert.equal(isMarketplaceTestContractor("test-contractor-db-id"), true);
  assert.equal(
    marketplaceTestLeadWhereForContractor("test-contractor-db-id"),
    null,
    "test visibility must fail closed unless both account IDs are configured",
  );
  assert.equal(hasInvalidMarketplaceTestConfiguration(), true);
  process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID = "test-homeowner-db-id";
  delete process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID;
  assert.equal(hasInvalidMarketplaceTestConfiguration(), true);
  assert.equal(isMarketplaceTestLead(testLead), true);
  assert.equal(
    marketplaceTestLeadWhereForHomeowner("test-homeowner-db-id")?.homeownerId,
    "test-homeowner-db-id",
    "an incomplete allowlist must still keep the test homeowner's jobs private",
  );
  assert.equal(canDiscoverMarketplaceTestLead(testLead, "ordinary-contractor"), false);

  process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID = "invalid";
  process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID = "test-contractor-db-id";
  assert.equal(getMarketplaceTestAccounts(), null);
  assert.equal(hasInvalidMarketplaceTestConfiguration(), true);
  assert.equal(isMarketplaceTestLead(testLead), false);

  process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID = "test-homeowner-db-id";
  process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID = "test-homeowner-db-id";
  assert.equal(getMarketplaceTestAccounts(), null);
  assert.equal(hasInvalidMarketplaceTestConfiguration(), true);
  assert.equal(canDiscoverMarketplaceTestLead(testLead, "test-homeowner-db-id"), false);
  delete process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID;
  delete process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID;
  assert.equal(hasInvalidMarketplaceTestConfiguration(), false);
  assert.equal(getMarketplaceTestAccounts(), null);
  assert.equal(canDiscoverMarketplaceTestLead(testLead, "test-contractor-db-id"), false);

  const routeSource = (path: string) => fs.readFileSync(path, "utf8");
  const routeContracts: Array<[string, RegExp[]]> = [
    [
      "app/api/homeowner/jobs/route.ts",
      [
        /homeownerLeadVisibilityWhere\(identity\.user\.dbUserId\)/,
        /hasInvalidMarketplaceTestConfiguration\(\)/,
        /const isTestHomeowner = isMarketplaceTestHomeowner\(identity\.user\.dbUserId\)/,
        /published:\s*true/,
        /isSeeded:\s*isTestHomeowner/,
      ],
    ],
    [
      "app/api/homeowner/jobs/[id]/route.ts",
      [
        /homeownerLeadVisibilityWhere\(authResult\.user\.dbUserId\)/,
        /isMarketplaceTestLead\(job\)/,
        /Test records are retained until cleanup is explicitly approved/,
      ],
    ],
    [
      "app/actions/submitLead.ts",
      [
        /isTestHomeowner\s*=\s*isMarketplaceTestHomeowner\(user\.id\)/,
        /hasInvalidMarketplaceTestConfiguration\(\)/,
        /isSeeded:\s*isTestHomeowner/,
        /if \(!lead\.isSeeded\)/,
      ],
    ],
    [
      "app/api/ai-estimates/[id]/post/route.ts",
      [
        /hasInvalidMarketplaceTestConfiguration\(\)/,
        /isTestHomeowner\s*=\s*isMarketplaceTestHomeowner\(\s*identity\.user\.dbUserId/,
        /homeownerId:\s*isTestHomeowner\s*\?\s*identity\.user\.dbUserId/,
        /isPublic:\s*!isTestHomeowner/,
        /isSeeded:\s*isTestHomeowner/,
        /if \(!isTestHomeowner\)[\s\S]*?deleteUnreferencedPrivatePhotos/,
      ],
    ],
    [
      "app/api/jobs/[id]/accept/route.ts",
      [
        /canDiscoverMarketplaceTestLead\(currentLead,\s*contractorId\)/,
        /if \(!isGod && !isTestJob\)/,
        /if \(!isTestJob\)[\s\S]*?sendJobAcceptedEmail/,
      ],
    ],
    [
      "app/api/private-photo/route.ts",
      [
        /marketplaceTestLeadWhereForContractor/,
        /visibleLead\.id === lead\.id && visibleLead\.hasAccess/,
      ],
    ],
    [
      "lib/subscription-access.ts",
      [
        /marketplaceTestLeadWhereForContractor\(contractorId\)/,
        /\.\.\.\(testLeadWhere\s*\?\s*\{\s*OR:\s*\[\{ isSeeded: false \}, testLeadWhere\]/,
        /canDiscoverMarketplaceTestLead\(lead,\s*dbContractorId\)/,
      ],
    ],
    [
      "app/api/jobs/[id]/apply/route.ts",
      [/where: \{ id: leadId, isSeeded: false \}/],
    ],
    [
      "app/api/quotes/route.ts",
      [
        /canUseMarketplaceTestConversation\(conversation\.job,\s*conversation\)/,
        /canUseMarketplaceTestConversation\(job,\s*conversation\)/,
      ],
    ],
    [
      "app/api/quotes/generate/route.ts",
      [/canUseMarketplaceTestConversation\(conversation\.job,\s*conversation\)/],
    ],
    [
      "app/api/quotes/[id]/send/route.ts",
      [
        /canUseMarketplaceTestConversation\(quote\.job,\s*quote\.conversation\)/,
        /suppressExternalMarketplaceNotifications\(quote\.job\)/,
      ],
    ],
    [
      "app/api/quotes/[id]/route.ts",
      [
        /canUseMarketplaceTestConversation/,
        /suppressExternalMarketplaceNotifications\(updatedQuote\.conversation\.job\)/,
        /Test quotes are retained until cleanup is explicitly approved/,
      ],
    ],
    [
      "app/api/quotes/[id]/action/route.ts",
      [
        /canUseMarketplaceTestConversation/,
        /suppressExternalMarketplaceNotifications\(quote\.conversation\.job\)/,
      ],
    ],
    [
      "app/api/quotes/[id]/revise/route.ts",
      [/canUseMarketplaceTestConversation/],
    ],
    [
      "app/api/conversations/[id]/messages/route.ts",
      [
        /canUseMarketplaceTestConversation\(conversation\.job,\s*conversation\)/,
        /suppressExternalMarketplaceNotifications\(conversation\.job\)/,
      ],
    ],
    [
      "app/api/conversations/[id]/route.ts",
      [
        /canUseMarketplaceTestConversation/,
        /Test conversations are retained until cleanup is explicitly approved/,
      ],
    ],
    [
      "app/api/conversations/for-thread/route.ts",
      [/canUseMarketplaceTestConversation/],
    ],
    [
      "app/api/threads/route.ts",
      [/canUseMarketplaceTestConversation/],
    ],
    [
      "app/api/threads/[threadId]/messages/route.ts",
      [
        /canUseMarketplaceTestConversation/,
        /suppressExternalMarketplaceNotifications\(conversation\.job\)/,
        /thread\.lead\.isSeeded/,
      ],
    ],
    [
      "app/api/messages/route.ts",
      [
        /thread\?\.lead\.isSeeded/,
        /\{\s*isSeeded:\s*false\s*\}/,
        /if \(lead\.isSeeded\)/,
      ],
    ],
    [
      "app/api/threads/create/route.ts",
      [/if \(lead\.isSeeded\)/],
    ],
    [
      "app/api/typing-indicators/route.ts",
      [/canUseMarketplaceTestConversation/, /thread\.lead\.isSeeded/],
    ],
    [
      "app/api/leads/[id]/accept/route.ts",
      [
        /canUseMarketplaceTestConversation/,
        /suppressExternalMarketplaceNotifications\(lead\)/,
      ],
    ],
    [
      "app/api/leads/[id]/mark-complete/route.ts",
      [/if \(lead\.isSeeded\)/],
    ],
    [
      "app/api/leads/[id]/confirm-complete/route.ts",
      [/if \(lead\.isSeeded\)/],
    ],
    [
      "app/api/saved-projects/[id]/publish/route.ts",
      [
        /hasInvalidMarketplaceTestConfiguration\(\)/,
        /isMarketplaceTestHomeowner\(\s*identity\.user\.dbUserId/,
        /homeownerId:\s*isTestHomeowner\s*\?\s*identity\.user\.dbUserId/,
        /isSeeded:\s*isTestHomeowner/,
        /if \(!lead\.isSeeded\)/,
      ],
    ],
    [
      "app/api/saved-projects/post-to-board/route.ts",
      [
        /hasInvalidMarketplaceTestConfiguration\(\)/,
        /isMarketplaceTestHomeowner\(\s*identity\.user\.dbUserId/,
        /homeownerId:\s*isTestHomeowner\s*\?\s*identity\.user\.dbUserId/,
      ],
    ],
    [
      "app/api/estimate/route.ts",
      [
        /hasInvalidMarketplaceTestConfiguration\(\)/,
        /isMarketplaceTestHomeowner\(authenticatedDbUserId\)/,
      ],
    ],
    [
      "app/api/estimates/route.ts",
      [/Test estimates are retained until cleanup is explicitly approved/],
    ],
    [
      "app/api/upload/route.ts",
      [/Test photos are retained until cleanup is explicitly approved/],
    ],
    [
      "app/api/saved-projects/[id]/route.ts",
      [
        /Test projects are retained until cleanup is explicitly approved/,
        /Test project photos are retained until cleanup is explicitly approved/,
      ],
    ],
    [
      "app/api/saved-projects/route.ts",
      [
        /Test projects are retained until cleanup is explicitly approved/,
        /Test project photos are retained until cleanup is explicitly approved/,
      ],
    ],
    [
      "app/api/cron/daily-digest/route.ts",
      [
        /isMarketplaceTestContractor\(contractor\.id\)/,
        /isMarketplaceTestHomeowner\(homeowner\.id\)/,
      ],
    ],
    [
      "lib/notifications.ts",
      [/if \(jobDetails\.isSeeded\)/],
    ],
  ];
  for (const [path, checks] of routeContracts) {
    const source = routeSource(path);
    for (const check of checks) {
      assert.match(source, check, `${path} must enforce marketplace test isolation`);
    }
  }

  const estimateRoute = routeSource("app/api/ai-estimate/route.ts");
  assert.match(
    estimateRoute,
    /const identity = await resolveHomeownerIdentity\(\);[\s\S]*?isMarketplaceTestHomeowner\(identity\.user\.dbUserId\)/,
    "test homeowners are blocked from paid estimates even when homeownerId is omitted",
  );
  const paidEstimatorRoute = routeSource("app/api/estimate/route.ts");
  const paidEstimateGuard = paidEstimatorRoute.indexOf(
    "isMarketplaceTestHomeowner(authenticatedDbUserId)",
  );
  const paidEstimateCall = paidEstimatorRoute.indexOf(
    "const estimate = await generateEstimateWithAstraFallback",
  );
  assert.ok(
    paidEstimateGuard !== -1 &&
      paidEstimateCall > paidEstimateGuard,
    "the main paid estimator blocks designated test homeowners before provider invocation",
  );

  const threadCreateRoute = routeSource("app/api/threads/create/route.ts");
  assert.match(threadCreateRoute, /if \(lead\.isSeeded\)/);
  const typingRoute = routeSource("app/api/typing-indicators/route.ts");
  assert.match(typingRoute, /canUseMarketplaceTestConversation/);
  assert.match(typingRoute, /thread\.lead\.isSeeded/);

  console.log("Marketplace test isolation authorization checks passed.");
} finally {
  if (ownerEnv === undefined) delete process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID;
  else process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID = ownerEnv;
  if (contractorEnv === undefined) delete process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID;
  else process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID = contractorEnv;
}
