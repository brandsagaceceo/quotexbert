import assert from "node:assert/strict";
import { NextRequest } from "next/server";

let sessionUserId: string | null = null;
let sessionEmail = "visitor@example.test";
let articleStatus = "draft";
let articleApprovedAt: Date | null = null;
let articleUpdateCount = 0;
let simulateConflict = false;
let listCount = 0;
let articleContent = "Article content";
let otherArticles: Array<{ content: string }> = [];
let scheduledFor: Date | null = null;
let scheduleDetails: string[] = [];

const moduleConstructor = require("node:module").Module as new (
  id: string,
) => NodeModule;
function installModuleMock(
  specifier: string,
  exports: Record<string, unknown>,
) {
  const filename = require.resolve(specifier);
  const mockedModule = new moduleConstructor(filename);
  mockedModule.filename = filename;
  mockedModule.loaded = true;
  mockedModule.exports = exports;
  require.cache[filename] = mockedModule;
}

installModuleMock("@clerk/nextjs/server", {
  auth: async () => ({ userId: sessionUserId }),
});
installModuleMock("@/lib/prisma", {
  prisma: {
    user: {
      findFirst: async () =>
        sessionUserId ? { id: "admin-db", email: sessionEmail } : null,
    },
    seoArticle: {
      findMany: async (args?: { where?: { id?: { not?: string } } }) => {
        if (args?.where?.id?.not) return otherArticles;
        listCount += 1;
        return [
          {
            id: "article-1",
            topicId: "whitby-kitchen-cabinet-replacement",
            title: "A Practical Ontario Home Renovation Planning Guide",
            slug: "topic-slug",
            excerpt: "An article excerpt for homeowner planning.",
            content: articleContent,
            category: "Kitchen",
            tags: "[]",
            seoTitle: "Ontario Renovation Planning: Homeowner Guide",
            seoDescription:
              "A sufficiently descriptive meta description for the article.",
            affiliateProductIds: "[]",
            status: articleStatus,
            scheduledFor,
            approvedAt: articleApprovedAt,
            publishedAt: null,
            generationError: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ];
      },
      findUnique: async () => ({
        id: "article-1",
        topicId: "whitby-kitchen-cabinet-replacement",
        status: articleStatus,
        updatedAt: new Date(),
        content: articleContent,
      }),
      updateMany: async (args: {
        data: { status: string; approvedAt?: Date | null };
      }) => {
        if (articleStatus === "published" || simulateConflict) return { count: 0 };
        articleUpdateCount += 1;
        articleStatus = args.data.status;
        if ("approvedAt" in args.data) articleApprovedAt = args.data.approvedAt ?? null;
        return { count: 1 };
      },
    },
    seoPublishingEvent: {
      findMany: async () => scheduleDetails.map((detail) => ({ articleId: "article-1", detail })),
    },
  },
});

const listRoute = require("../app/api/admin/seo-articles/route") as {
  GET: () => Promise<Response>;
};
const actionRoute =
  require("../app/api/admin/seo-articles/[id]/action/route") as {
    POST: (
      request: NextRequest,
      context: { params: { id: string } },
    ) => Promise<Response>;
  };
const articleRoute = require("../app/api/admin/seo-articles/[id]/route") as {
  PUT: (
    request: NextRequest,
    context: { params: { id: string } },
  ) => Promise<Response>;
};

const articleEdits = {
  title: "A Practical Ontario Home Renovation Planning Guide",
  excerpt:
    "Learn how to plan a renovation scope, compare local quotes, choose materials, and prepare useful questions before work begins.",
  content: Array.from(
    { length: 3 },
    (_, section) =>
      `## Planning step ${section + 1}\n\n${Array.from(
        { length: 140 },
        (_, word) => `advice${section}item${word}`,
      ).join(" ")}`,
  ).join("\n\n"),
  seoTitle: "Ontario Renovation Planning: Homeowner Guide",
  seoDescription:
    "Plan an Ontario renovation with practical advice on scope, local quotes, material choices, timelines, and questions for qualified contractors.",
  tags: ["Ontario renovation"],
  affiliateProductIds: [],
};

async function postAction(action: string) {
  return actionRoute.POST(
    new NextRequest(
      "http://localhost/api/admin/seo-articles/article-1/action",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      },
    ),
    { params: { id: "article-1" } },
  );
}

async function putArticle() {
  return articleRoute.PUT(
    new NextRequest("http://localhost/api/admin/seo-articles/article-1", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(articleEdits),
    }),
    { params: { id: "article-1" } },
  );
}

async function main() {
  const originalVercelEnv = process.env.VERCEL_ENV;
  const denied = await listRoute.GET();
  assert.equal(denied.status, 403);
  assert.equal(listCount, 0);

  sessionUserId = "clerk-visitor";
  sessionEmail = "visitor@example.test";
  assert.equal((await listRoute.GET()).status, 403);
  assert.equal(listCount, 0);

  sessionUserId = "clerk-admin";
  sessionEmail = "brandsagaceo@gmail.com";
  const listed = await listRoute.GET();
  assert.equal(listed.status, 200);
  assert.equal(listCount, 1);

  articleContent = articleEdits.content;
  otherArticles = [{ content: articleEdits.content }];
  const updatesBeforeDuplicate = articleUpdateCount;
  assert.equal((await postAction("approve")).status, 409);
  assert.equal(articleStatus, "draft");
  assert.equal(articleUpdateCount, updatesBeforeDuplicate);
  otherArticles = [];
  articleContent = "Article content";

  assert.equal((await postAction("publish")).status, 409);
  assert.equal(articleStatus, "draft");
  simulateConflict = true;
  assert.equal((await postAction("approve")).status, 409);
  assert.equal(articleStatus, "draft");
  simulateConflict = false;
  assert.equal((await postAction("approve")).status, 200);
  assert.equal(articleStatus, "approved");
  assert.ok(articleApprovedAt);
  scheduledFor = new Date("2026-04-06T14:00:00Z");
  let reviewList = await (await listRoute.GET()).json();
  assert.equal(reviewList.articles[0].autoScheduleAuthorized, false);
  scheduleDetails = [JSON.stringify({ approvedAt: articleApprovedAt.toISOString(), scheduledFor: scheduledFor.toISOString() })];
  reviewList = await (await listRoute.GET()).json();
  assert.equal(reviewList.articles[0].autoScheduleAuthorized, true);

  assert.equal((await putArticle()).status, 200);
  assert.equal(articleStatus, "draft");
  assert.equal(articleApprovedAt, null);
  assert.equal((await postAction("approve")).status, 200);
  assert.equal(articleStatus, "approved");
  assert.equal((await postAction("reject")).status, 200);
  assert.equal(articleStatus, "rejected");
  assert.equal((await putArticle()).status, 200);
  assert.equal(articleStatus, "draft");
  assert.equal(articleApprovedAt, null);
  assert.equal((await postAction("approve")).status, 200);
  assert.equal(articleStatus, "approved");

  process.env.VERCEL_ENV = "preview";
  assert.equal((await postAction("publish")).status, 403);
  assert.equal(articleStatus, "approved");

  process.env.VERCEL_ENV = "production";
  assert.equal((await postAction("publish")).status, 200);
  assert.equal(articleStatus, "published");
  assert.equal((await putArticle()).status, 409);
  assert.equal(articleUpdateCount, 7);
  if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = originalVercelEnv;

  console.log("SEO admin authorization and approval workflow tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
