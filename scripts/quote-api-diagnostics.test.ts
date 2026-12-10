import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

let sessionId: string | null = null;
let dbUser: { id: string; email: string; name: string | null } | null = null;
let failQuery = false;
let lastWhere: unknown;
let createdQuote: unknown = null;
let activeContractor = true;
const conversation = {
  id: "conversation",
  homeownerId: "homeowner",
  contractorId: "contractor",
  jobId: "job",
  job: { homeownerId: "homeowner", isSeeded: false, title: "Test" },
};
const prisma = {
  user: {
    findFirst: async () => dbUser,
    findUnique: async () => ({ id: dbUser?.id, role: "contractor", isActive: activeContractor }),
  },
  conversation: { findUnique: async () => conversation },
  lead: { findUnique: async () => ({ id: "job", homeownerId: "homeowner", isSeeded: false, title: "Test" }) },
  quote: {
    findMany: async ({ where }: { where: unknown }) => {
      lastWhere = where;
      if (failQuery) throw new Error("simulated database failure");
      return [];
    },
    create: async (args: unknown) => {
      createdQuote = args;
      return { id: "draft", status: "draft" };
    },
  },
};

const ModuleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mockModule(specifier: string, exports: Record<string, unknown>) {
  const filename = require.resolve(specifier);
  const mocked = new ModuleConstructor(filename);
  mocked.filename = filename;
  mocked.loaded = true;
  mocked.exports = exports;
  require.cache[filename] = mocked;
}
mockModule("@clerk/nextjs/server", { auth: async () => ({ userId: sessionId }) });
mockModule("@/lib/prisma", { prisma });
mockModule("@/lib/quote-lifecycle", { HOMEOWNER_VISIBLE_QUOTE_STATUSES: ["sent", "accepted"] });
mockModule("@/lib/marketplace-test-isolation", { canUseMarketplaceTestConversation: () => false });

const { GET, POST } = require("../app/api/quotes/route") as {
  GET: (request: NextRequest) => Promise<Response>;
  POST: (request: NextRequest) => Promise<Response>;
};
const request = () => new NextRequest("http://localhost/api/quotes?conversationId=conversation");

test("quote GET distinguishes missing session, missing DB user, and outsider", async () => {
  sessionId = null;
  dbUser = null;
  let response = await GET(request());
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Authentication required" });
  sessionId = "clerk";
  response = await GET(request());
  assert.equal(response.status, 404);
  dbUser = { id: "outsider", email: "outside@example.test", name: null };
  response = await GET(request());
  assert.equal(response.status, 403);
});

test("manual draft creation requires a session and conversation owner and permits a zero-cost draft", async () => {
  const manualRequest = () => new NextRequest("http://localhost/api/quotes", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      conversationId: "conversation", jobId: "job", title: "Test",
      description: "Test description", scope: "Test scope", totalCost: 0,
    }),
  });
  createdQuote = null;
  sessionId = null;
  assert.equal((await POST(manualRequest())).status, 401);
  assert.equal(createdQuote, null);
  sessionId = "clerk";
  dbUser = { id: "outsider", email: "outside@example.test", name: null };
  assert.equal((await POST(manualRequest())).status, 403);
  assert.equal(createdQuote, null);
  dbUser = { id: "contractor", email: "contractor@example.test", name: null };
  activeContractor = false;
  assert.equal((await POST(manualRequest())).status, 403);
  assert.equal(createdQuote, null);
  activeContractor = true;
  const response = await POST(manualRequest());
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { quote: { id: "draft", status: "draft" } });
  const payload = createdQuote as { data: { totalCost: number; status: string; contractorId: string } } | null;
  assert.ok(payload);
  assert.equal(payload.data.totalCost, 0);
  assert.equal(payload.data.status, "draft");
  assert.equal(payload.data.contractorId, "contractor");
});

test("quote GET scopes participants and reports database errors", async () => {
  sessionId = "clerk";
  dbUser = { id: "contractor", email: "contractor@example.test", name: null };
  failQuery = false;
  let response = await GET(request());
  assert.equal(response.status, 200);
  assert.deepEqual(lastWhere, { conversationId: "conversation", jobId: "job", contractorId: "contractor" });
  assert.deepEqual(await response.json(), { quotes: [] });
  dbUser = { id: "homeowner", email: "homeowner@example.test", name: null };
  response = await GET(request());
  assert.equal(response.status, 200);
  assert.deepEqual(lastWhere, {
    conversationId: "conversation", jobId: "job", status: { in: ["sent", "accepted"] },
  });
  const originalError = console.error;
  console.error = () => {};
  try {
    failQuery = true;
    response = await GET(request());
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "Failed to fetch quotes" });
  } finally {
    failQuery = false;
    console.error = originalError;
  }
});
