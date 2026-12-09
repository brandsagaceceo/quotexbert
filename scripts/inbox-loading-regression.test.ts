import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const inboxRoute = fs.readFileSync("app/api/threads/route.ts", "utf8");

// Conversation rows and legacy Thread rows have different unread-count shapes.
// The response normalizer must handle both without dereferencing a missing _count.
assert.match(
  inboxRoute,
  /unreadCount: t\.unreadCount \?\? t\._count\?\.messages \?\? 0/,
  "mixed Conversation and legacy Thread rows normalize unread counts safely",
);
assert.match(inboxRoute, /prisma\.conversation\.findMany/, "homeowner and contractor inboxes include isolated Conversations");
assert.match(inboxRoute, /where: currentUser\?\.role === "contractor"\s*\n\s*\? \{ contractorId: dbUserId \}\s*\n\s*: \{ homeownerId: dbUserId \}/, "each role is restricted to its own Conversation participant field");
assert.match(inboxRoute, /conversations: \{ none: \{\} \}/, "legacy Threads are only used when no isolated Conversation exists");
assert.doesNotMatch(inboxRoute, /unreadCount: t\._count\.messages,/, "inbox no longer assumes every row has a legacy _count relation");

test("inbox refresh validates responses and updates the open conversation", async () => {
  const source = fs.readFileSync("app/messages/page.tsx", "utf8");
  const ast = ts.createSourceFile("page.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let loader: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "fetchThreads") loader = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(loader);
  const code = ts.transpileModule(`(${loader.getText(ast)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  let payload: unknown = { threads: {}, selfUserId: "homeowner" };
  let selected = { id: "conv", lead: { status: "assigned" } };
  let error: string | null = null;
  let updated = false;
  const load = vm.runInNewContext(code, {
    user: { id: "homeowner" }, process: { env: { NODE_ENV: "test" } },
    fetch: async () => ({ ok: true, json: async () => payload }),
    setLoading: () => {}, setThreadsError: (value: string | null) => { error = value; },
    setThreads: () => { updated = true; }, setSelfUserId: () => {},
    setSelectedThread: (update: (value: typeof selected) => typeof selected) => { selected = update(selected); },
    console: { error: () => {} },
  }) as () => Promise<void>;
  await load();
  assert.equal(updated, false);
  assert.match(error ?? "", /Could not load conversations/);
  payload = { threads: [{ id: "conv", lead: { status: "completed" } }], selfUserId: "homeowner" };
  await load();
  assert.equal(error, null);
  assert.equal(selected.lead.status, "completed");
});

test("quote loading reports failures, recovers, and ignores a different thread", async () => {
  const source = fs.readFileSync("app/messages/page.tsx", "utf8");
  const ast = ts.createSourceFile("page.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let loader: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "fetchLatestQuotes") loader = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(loader);
  const code = ts.transpileModule(`(${loader.getText(ast)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const currentThread = { current: "thread-1" };
  let status = 500;
  let payload: unknown = { quotes: [] };
  let releaseRequest: (() => void) | undefined;
  let delayRequest = false;
  let error: string | null = null;
  let loaded: string | null = null;
  const state: { quotes: Array<{ id: string }> | null } = { quotes: null };
  const getQuotes = () => state.quotes;
  const load = vm.runInNewContext(code, {
    user: { role: "contractor" }, currentBridgeThreadIdRef: currentThread,
    quoteFetchVersionRef: { current: 0 },
    fetch: async () => {
      const requestStatus = status;
      const requestPayload = payload;
      if (delayRequest) await new Promise<void>(resolve => { releaseRequest = resolve; });
      return { ok: requestStatus === 200, status: requestStatus, json: async () => requestPayload };
    },
    setIsFetchingQuotes: () => {},
    setQuotesError: (value: string | null) => { error = value; },
    setLoadedQuotesConversationId: (value: string) => { loaded = value; },
    setLatestQuotes: (value: Array<{ id: string }>) => { state.quotes = value; },
    console: { error: () => {} },
  }) as (conversationId: string, threadId?: string) => Promise<void>;

  await load("conversation-1");
  assert.match(error ?? "", /Could not load quotes/);
  assert.equal(loaded, null);
  assert.equal(getQuotes(), null);
  status = 200;
  payload = { quotes: "invalid" };
  await load("conversation-1");
  assert.match(error ?? "", /Could not load quotes/);
  payload = { quotes: [{ id: "draft", status: "draft" }] };
  await load("conversation-1");
  assert.equal(error, null);
  assert.equal(loaded, "conversation-1");
  assert.equal(getQuotes()?.[0]?.id, "draft");
  status = 401;
  delayRequest = true;
  const staleRequest = load("conversation-1", "thread-1");
  currentThread.current = "thread-2";
  assert.ok(releaseRequest);
  releaseRequest();
  await staleRequest;
  assert.equal(error, null);
  currentThread.current = "thread-1";
  status = 500;
  const olderRequest = load("conversation-1", "thread-1");
  assert.ok(releaseRequest);
  const releaseOlder = releaseRequest;
  delayRequest = false;
  status = 200;
  payload = { quotes: [{ id: "newer", status: "sent" }] };
  await load("conversation-1", "thread-1");
  releaseOlder();
  await olderRequest;
  assert.equal(error, null);
  assert.equal(getQuotes()?.[0]?.id, "newer");
  assert.match(source, /loadedQuotesConversationId === bridgeConversationId && !quotesError/);
  assert.match(source, /disabled=\{bridgeLoading \|\| showQuoteBuilder \|\| !!quotesError/);
});

console.log("inbox-loading regression tests passed");