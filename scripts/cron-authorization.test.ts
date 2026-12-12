import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { NextRequest } from "next/server";

const ModuleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mockModule(specifier: string, exports: Record<string, unknown>) {
  const filename = require.resolve(specifier);
  const mocked = new ModuleConstructor(filename);
  mocked.filename = filename;
  mocked.loaded = true;
  mocked.exports = exports;
  require.cache[filename] = mocked;
}

let queries: Array<{ model: string; args: unknown }> = [];
let drafts = 0;
let followupFixtures = false;
let followupQuery = 0;
let writes: Array<{ model: string; args: unknown }> = [];
const findMany = (model: string) => async (args: unknown) => {
  queries.push({ model, args });
  if (model === "lead" && followupFixtures) {
    followupQuery++;
    return [{ id: "job", homeownerId: "homeowner", title: "Test", viewCount: 2 }];
  }
  return [];
};
const write = (model: string) => async (args: unknown) => {
  writes.push({ model, args });
  return {};
};
mockModule("@/lib/prisma", {
  prisma: {
    lead: { findMany: findMany("lead"), update: write("lead") },
    user: { findMany: findMany("user") },
    emailEvent: { findMany: findMany("emailEvent") },
    notification: { create: write("notification") },
  },
});

test("authorized contractor follow-up retains both notifications and watermarks", async () => {
  const originalSecret = process.env.CRON_SECRET;
  const originalLog = console.log;
  console.log = () => {};
  process.env.CRON_SECRET = "test-secret";
  queries = [];
  writes = [];
  followupFixtures = true;
  followupQuery = 0;
  try {
    const handler = routes[0]?.route.POST;
    assert.ok(handler);
    const response = await handler(new NextRequest("http://localhost/api/cron/contractor-followup", {
      method: "POST", headers: { authorization: "Bearer test-secret" },
    }));
    assert.equal(response.status, 200);
    assert.equal(followupQuery, 2);
    assert.deepEqual(writes.map(item => item.model), ["notification", "lead", "notification", "lead"]);
    assert.deepEqual(writes.map(item => (item.args as { data: unknown }).data), [
      {
        userId: "homeowner", type: "job_no_response", title: "No contractors have responded yet",
        message: "Your job \"Test\" hasn't received any bids yet. We've reached out to matching contractors in your area.",
        relatedId: "job", relatedType: "job", read: false,
      },
      { followUpSent: true },
      {
        userId: "homeowner", type: "job_viewed_no_bid", title: "Contractors viewed your job",
        message: "2 contractors viewed your job \"Test\" but haven't bid yet. Try adding more photos or details to get faster quotes.",
        relatedId: "job", relatedType: "job", read: false,
      },
      { viewedNoBidFollowUpSent: true },
    ]);
  } finally {
    followupFixtures = false;
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
    console.log = originalLog;
  }
});
mockModule("@/lib/god-access", {
  isGodUser: () => false,
  isUnlimitedTestContractor: () => false,
});
mockModule("@/lib/email", {});
mockModule("@/lib/subscription-access", { categoryMatchesEntitlement: () => false });
mockModule("@/lib/marketplace-test-isolation", {
  isMarketplaceTestContractor: () => false,
  isMarketplaceTestHomeowner: () => false,
});
mockModule("@/lib/founding-contractor-config", { isFoundingOfferEnabled: () => true });
mockModule("@/lib/notification-helpers", {});
mockModule("@/lib/seo/article-generation", {
  isSeoDraftAutomationEnabled: () => false,
  generateNextSeoDraft: () => { drafts++; },
});
mockModule("@/lib/seo/scheduled-publishing", {
  isSeoScheduledPublishingEnabled: () => false,
  publishDueSeoArticle: async () => ({ publishedCount: 0, reason: "disabled" }),
});

type Route = { GET: (request: NextRequest) => Promise<Response>; POST?: (request: NextRequest) => Promise<Response> };
const routes: Array<{ path: string; route: Route; expectedModels: string[] }> = [
  { path: "contractor-followup", route: require("../app/api/cron/contractor-followup/route"), expectedModels: ["lead", "lead"] },
  { path: "daily-digest", route: require("../app/api/cron/daily-digest/route"), expectedModels: ["user", "user"] },
  { path: "contractor-onboarding-reminder", route: require("../app/api/cron/contractor-onboarding-reminder/route"), expectedModels: ["emailEvent"] },
  { path: "relist-inactive-jobs", route: require("../app/api/cron/relist-inactive-jobs/route"), expectedModels: ["lead"] },
  { path: "inspiration-drafts", route: require("../app/api/cron/inspiration-drafts/route"), expectedModels: [] },
  { path: "inspiration-publishing", route: require("../app/api/cron/inspiration-publishing/route"), expectedModels: [] },
  { path: "seo-drafts", route: require("../app/api/cron/seo-drafts/route"), expectedModels: [] },
  { path: "seo-publishing", route: require("../app/api/cron/seo-publishing/route"), expectedModels: [] },
];

test("all scheduled and cron routes fail closed before work and accept valid credentials", async () => {
  const originalSecret = process.env.CRON_SECRET;
  const originalError = console.error;
  const originalLog = console.log;
  const inspirationFlagNames = [
    "INSPIRATION_FEED_ENABLED",
    "INSPIRATION_DATABASE_READY",
    "INSPIRATION_DRAFT_AUTOMATION_ENABLED",
    "INSPIRATION_SCHEDULED_PUBLISHING_ENABLED",
  ];
  const originalInspirationFlags = new Map(
    inspirationFlagNames.map((name) => [name, process.env[name]]),
  );
  console.error = () => {};
  console.log = () => {};
  try {
    process.env.INSPIRATION_FEED_ENABLED = "false";
    process.env.INSPIRATION_DATABASE_READY = "false";
    process.env.INSPIRATION_DRAFT_AUTOMATION_ENABLED = "false";
    process.env.INSPIRATION_SCHEDULED_PUBLISHING_ENABLED = "false";
    const config = JSON.parse(fs.readFileSync("vercel.json", "utf8")) as { crons: Array<{ path: string }> };
    const inspirationCrons = config.crons
      .filter(({ path }) => path.startsWith("/api/cron/inspiration-"))
      .sort((left, right) => left.path.localeCompare(right.path));
    assert.deepEqual(inspirationCrons, [
      { path: "/api/cron/inspiration-drafts", schedule: "0 14 * * *" },
      { path: "/api/cron/inspiration-publishing", schedule: "0 * * * *" },
    ]);
    assert.equal(new Set(config.crons.map(({ path }) => path)).size, config.crons.length);
    for (const cron of config.crons) {
      assert.ok(routes.some(({ path }) => cron.path === `/api/cron/${path}`), cron.path);
    }
    const diskRoutes = fs.readdirSync("app/api/cron", { withFileTypes: true })
      .filter(entry => entry.isDirectory() && fs.existsSync(`app/api/cron/${entry.name}/route.ts`))
      .map(entry => entry.name).sort();
    assert.ok(routes.every(({ path }) => diskRoutes.includes(path)));

    for (const { path, route, expectedModels } of routes) {
      for (const method of ["GET", "POST"] as const) {
        const handler = route[method];
        if (!handler) continue;
        const request = (authorization?: string) => new NextRequest(`http://localhost/api/cron/${path}`, {
          method, headers: authorization ? { authorization } : {},
        });
        for (const secret of [undefined, "", "   "]) {
          if (secret === undefined) delete process.env.CRON_SECRET;
          else process.env.CRON_SECRET = secret;
          queries = [];
          writes = [];
          assert.equal((await handler(request("Bearer test-secret"))).status, 503, `${path} ${method} missing secret`);
          assert.equal(queries.length, 0);
          assert.equal(writes.length, 0);
        }
        process.env.CRON_SECRET = "test-secret";
        for (const header of [undefined, "Bearer wrong-secret", "Basic test-secret", "Bearer test-secret-extra"]) {
          queries = [];
          writes = [];
          assert.equal((await handler(request(header))).status, 401, `${path} ${method} unauthorized`);
          assert.equal(queries.length, 0);
          assert.equal(writes.length, 0);
        }
        queries = [];
        assert.equal((await handler(request("Bearer test-secret"))).status, 200, `${path} ${method} authorized`);
        assert.deepEqual(queries.map(query => query.model), expectedModels);
        if (path === "contractor-followup") {
          assert.deepEqual(queries.map(query => (query.args as { select: unknown }).select), [
            { id: true, homeownerId: true, title: true },
            { id: true, homeownerId: true, title: true, viewCount: true },
          ]);
        }
      }
    }
    assert.equal(drafts, 0);
  } finally {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
    for (const [name, value] of originalInspirationFlags) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    console.error = originalError;
    console.log = originalLog;
  }
});
