// Quote-notification regression: new quote, request-changes, revised quote, accept.
// Source-assertion style (matches scripts/job-fairness.test.ts). Confirms each quote
// action produces exactly one in-app notification + one email to the correct recipient,
// and that none of this is routed through the plain-message send endpoint.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const putRoute = fs.readFileSync("app/api/quotes/[id]/route.ts", "utf8");
const actionRoute = fs.readFileSync("app/api/quotes/[id]/action/route.ts", "utf8");
const homeownerActionRoute = fs.readFileSync("app/api/homeowner/quotes/[id]/route.ts", "utf8");
const emailLib = fs.readFileSync("lib/email.ts", "utf8");

// 1. New quote AND revised quote both transition through the same single PUT
//    status:"sent" branch -> one notification + one email to the homeowner.
assert.match(putRoute, /if \(requestedStatus === "sent"\) \{[\s\S]*?prisma\.notification\.create/, "sending a quote (new or revised) notifies the homeowner");
assert.match(putRoute, /userId: updatedQuote\.conversation\.homeowner\.id,\s*\n\s*type: "quote_received"/, "notification targets the homeowner, not the contractor");
assert.match(putRoute, /sendQuoteReceivedEmail/, "an email is sent to the homeowner on quote send");
// Only ONE notification.create call should exist inside the whole PUT handler (no duplicate).
assert.equal((putRoute.match(/prisma\.notification\.create/g) || []).length, 1, "PUT sends exactly one notification (no duplicates for new vs revised)");

// 2. Request changes -> contractor notification + email (homeowner -> contractor).
assert.match(actionRoute, /type: 'quote_revision_requested'/, "request_changes notifies the contractor");
assert.match(actionRoute, /userId: quote\.conversation\.contractorId,[\s\S]*?type: 'quote_revision_requested'/, "revision-requested notification targets the contractor");
assert.match(actionRoute, /sendQuoteChangeRequestEmail/, "request_changes emails the contractor");

// 4. Accept quote -> contractor notification + email (the email leg was previously missing).
assert.match(actionRoute, /type: 'quote_accepted'/, "accept notifies the contractor in-app");
assert.match(actionRoute, /sendQuoteAcceptedEmail/, "accept now also emails the contractor (previously missing)");
assert.match(emailLib, /export async function sendQuoteAcceptedEmail/, "sendQuoteAcceptedEmail exists in lib/email.ts");
assert.match(
  homeownerActionRoute,
  /type: action === "accept" \? "quote_accepted" : "quote_rejected"/,
  "homeowner quote decisions use the notification types rendered by the contractor bell",
);
assert.match(
  homeownerActionRoute,
  /relatedType: "quote",[\s\S]*quoteId,[\s\S]*conversationId: quote\.conversation\.id/,
  "homeowner quote decisions include enough metadata to open the affected contractor quote",
);
assert.match(
  homeownerActionRoute,
  /tx\.conversationMessage\.create[\s\S]*tx\.conversation\.update[\s\S]*lastMessageAt: new Date\(\)/,
  "accepting a quote must move its new conversation message to the top of the inbox",
);

// No duplicates: exactly one notification.create per action branch in action/route.ts.
const acceptBranch = actionRoute.slice(actionRoute.indexOf("if (action === 'accept')"), actionRoute.indexOf("// action === 'request_changes'"));
assert.equal((acceptBranch.match(/tx\.notification\.create/g) || []).length, 1, "accept branch creates exactly one notification");
const requestChangesBranch = actionRoute.slice(actionRoute.indexOf("// action === 'request_changes'"));
assert.equal((requestChangesBranch.match(/tx\.notification\.create/g) || []).length, 1, "request_changes branch creates exactly one notification");

// Quote notifications must NOT be routed through the plain-message send endpoint.
assert.doesNotMatch(putRoute, /api\/threads\/.*\/messages/, "PUT quote route does not call the plain-message send API");
assert.doesNotMatch(actionRoute, /fetch\(.*\/api\/threads\//, "quote action route does not call the plain-message send API");

test("homeowner quote decisions roll back if their in-app follow-up fails", async () => {
  const lifecycleSource = fs.readFileSync("lib/quote-lifecycle.ts", "utf8");
  const compileFunction = (source: string, name: string) => {
    const ast = ts.createSourceFile("route.ts", source, ts.ScriptTarget.Latest, true);
    const node = ast.statements.find((statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === name,
    );
    assert.ok(node);
    return ts.transpileModule(`(${node.getText(ast).replace(/^export\s+/, "")})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText;
  };
  type State = { quoteStatus: string; leadStatus: string; notifications: number; messages: number };
  const run = async (action: "accept" | "reject", failure?: "notification" | "message") => {
    let state: State = { quoteStatus: "sent", leadStatus: "open", notifications: 0, messages: 0 };
    const quote = {
      id: "quote", jobId: "job", contractorId: "contractor", totalCost: 100,
      job: { id: "job", title: "Job", homeownerId: "homeowner" },
      conversation: { id: "conversation", jobId: "job", homeownerId: "homeowner", contractorId: "contractor" },
    };
    const prisma = {
      user: { findUnique: async () => ({ id: "homeowner", role: "homeowner", isActive: true }) },
      quote: { findUnique: async () => ({ ...quote, status: state.quoteStatus }) },
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
        const draft = { ...state };
        const tx = {
          lead: { updateMany: async () => { draft.leadStatus = "in_progress"; return { count: 1 }; } },
          quote: {
            updateMany: async ({ data }: { data: { status: string } }) => {
              if (draft.quoteStatus !== "sent") return { count: 0 };
              draft.quoteStatus = data.status;
              return { count: 1 };
            },
            findUniqueOrThrow: async () => ({ ...quote, status: draft.quoteStatus }),
          },
          notification: { create: async () => { if (failure === "notification") throw new Error("notification failed"); draft.notifications++; } },
          conversationMessage: { create: async () => { if (failure === "message") throw new Error("message failed"); draft.messages++; } },
          conversation: { update: async () => ({}) },
        };
        const result = await callback(tx);
        state = draft;
        return result;
      },
    };
    const context = vm.createContext({
      prisma, resolveAuthUser: async () => ({ user: { dbUserId: "homeowner" } }),
      NextResponse: { json: (body: unknown, options?: { status: number }) => ({ body, status: options?.status ?? 200 }) },
      QuoteAcceptanceConflictError: class extends Error {},
      console: { error: () => {} },
    });
    context.acceptQuoteForHomeowner = vm.runInContext(compileFunction(lifecycleSource, "acceptQuoteForHomeowner"), context);
    const post = vm.runInContext(compileFunction(homeownerActionRoute, "POST"), context) as (
      request: { json: () => Promise<{ action: string }> },
      params: { params: Promise<{ id: string }> },
    ) => Promise<{ status: number }>;
    const response = await post({ json: async () => ({ action }) }, { params: Promise.resolve({ id: "quote" }) });
    return { status: response.status, state };
  };
  const unchanged = { quoteStatus: "sent", leadStatus: "open", notifications: 0, messages: 0 };
  assert.deepEqual(await run("accept", "notification"), { status: 500, state: unchanged });
  assert.deepEqual(await run("accept", "message"), { status: 500, state: unchanged });
  assert.deepEqual(await run("reject", "notification"), { status: 500, state: unchanged });
  assert.deepEqual(await run("accept"), { status: 200, state: { quoteStatus: "accepted", leadStatus: "in_progress", notifications: 1, messages: 1 } });
  assert.deepEqual(await run("reject"), { status: 200, state: { quoteStatus: "rejected", leadStatus: "open", notifications: 1, messages: 0 } });
});

test("quote actions deliver to the contractor conversation atomically", async () => {
  const lifecycleSource = fs.readFileSync("lib/quote-lifecycle.ts", "utf8");
  const compileFunction = (source: string, name: string) => {
    const ast = ts.createSourceFile("route.ts", source, ts.ScriptTarget.Latest, true);
    const node = ast.statements.find((statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === name,
    );
    assert.ok(node);
    return ts.transpileModule(`(${node.getText(ast).replace(/^export\s+/, "")})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText;
  };
  type State = { quoteStatus: string; leadStatus: string; notifications: number; messages: Array<{ conversationId: string; receiverId: string; content: string }> };
  const run = async (action: "accept" | "request_changes", failure?: "notification" | "message") => {
    let state: State = { quoteStatus: "sent", leadStatus: "open", notifications: 0, messages: [] };
    const quote = {
      id: "quote", title: "Estimate", jobId: "job", contractorId: "contractor", totalCost: 100,
      contractor: { id: "contractor", email: null },
      conversation: { id: "conversation", homeownerId: "homeowner", contractorId: "contractor",
        job: { id: "job", title: "Job", homeownerId: "homeowner", isSeeded: false } },
    };
    const prisma = {
      user: { findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === "homeowner" ? { id: "homeowner", role: "homeowner", isActive: true, name: "Homeowner", homeownerProfile: null } : null },
      quote: { findUnique: async () => ({ ...quote, status: state.quoteStatus }) },
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
        const draft: State = { ...state, messages: [...state.messages] };
        const tx = {
          lead: { updateMany: async () => { draft.leadStatus = "in_progress"; return { count: 1 }; } },
          quote: {
            updateMany: async ({ data }: { data: { status: string } }) => { draft.quoteStatus = data.status; return { count: 1 }; },
            findUniqueOrThrow: async () => ({ ...quote, status: draft.quoteStatus }),
          },
          notification: { create: async () => { if (failure === "notification") throw new Error("notification failed"); draft.notifications++; } },
          conversationMessage: { create: async ({ data }: { data: State["messages"][number] }) => {
            if (failure === "message") throw new Error("message failed");
            draft.messages.push(data);
          } },
          conversation: { update: async () => ({}) },
        };
        const result = await callback(tx);
        state = draft;
        return result;
      },
    };
    const context = vm.createContext({
      prisma, resolveAuthUser: async () => ({ user: { dbUserId: "homeowner" } }),
      NextResponse: { json: (body: unknown, options?: { status: number }) => ({ body, status: options?.status ?? 200 }) },
      QuoteAcceptanceConflictError: class extends Error {},
      canUseMarketplaceTestConversation: () => true, suppressExternalMarketplaceNotifications: () => true,
      emitQuoteSignal: async () => {}, console: { error: () => {} },
    });
    context.acceptQuoteForHomeowner = vm.runInContext(compileFunction(lifecycleSource, "acceptQuoteForHomeowner"), context);
    const post = vm.runInContext(compileFunction(actionRoute, "POST"), context) as (
      request: { json: () => Promise<{ action: string; note: string }> },
      params: { params: Promise<{ id: string }> },
    ) => Promise<{ status: number }>;
    const response = await post({ json: async () => ({ action, note: "Please revise" }) }, { params: Promise.resolve({ id: "quote" }) });
    return { status: response.status, state };
  };
  for (const action of ["accept", "request_changes"] as const) {
    for (const failure of ["message", "notification"] as const) {
      const result = await run(action, failure);
      assert.equal(result.status, 500);
      assert.equal(result.state.quoteStatus, "sent");
      assert.equal(result.state.notifications, 0);
      assert.equal(result.state.messages.length, 0);
    }
    const result = await run(action);
    assert.equal(result.status, 200);
    assert.equal(result.state.quoteStatus, action === "accept" ? "accepted" : "revision_requested");
    assert.equal(result.state.notifications, 1);
    assert.equal(result.state.messages.length, 1);
    assert.equal(result.state.messages[0]?.conversationId, "conversation");
    assert.equal(result.state.messages[0]?.receiverId, "contractor");
    if (action === "request_changes") assert.match(result.state.messages[0]?.content ?? "", /Please revise/);
  }
});

console.log("quote-notifications tests passed");
