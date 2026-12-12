import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import {
  isConversationMessagePair,
  isConversationParticipant,
  isLegacyMessagePair,
  isLegacyThreadParticipant,
  legacyMessageVisibilityWhere,
} from "../lib/messaging-access";

const homeowner = "homeowner-db-id";
const contractor = "contractor-db-id";
const contractorTwo = "second-contractor-db-id";
const outsider = "outsider-db-id";
const conversation = { homeownerId: homeowner, contractorId: contractor };
const legacyContractors = [contractor, contractorTwo];

assert.equal(isConversationParticipant(homeowner, conversation), true);
assert.equal(isConversationParticipant(contractor, conversation), true);
assert.equal(isConversationParticipant(outsider, conversation), false);
assert.equal(
  isConversationMessagePair(homeowner, contractor, conversation),
  true,
);
assert.equal(
  isConversationMessagePair(contractor, homeowner, conversation),
  true,
);
assert.equal(
  isConversationMessagePair(homeowner, outsider, conversation),
  false,
);
assert.equal(
  isConversationMessagePair(contractor, contractor, conversation),
  false,
);

assert.equal(
  isLegacyThreadParticipant(homeowner, homeowner, legacyContractors),
  true,
);
assert.equal(
  isLegacyThreadParticipant(contractorTwo, homeowner, legacyContractors),
  true,
);
assert.equal(
  isLegacyThreadParticipant(outsider, homeowner, legacyContractors),
  false,
);
assert.equal(
  isLegacyMessagePair(homeowner, contractorTwo, homeowner, legacyContractors),
  true,
);
assert.equal(
  isLegacyMessagePair(contractorTwo, homeowner, homeowner, legacyContractors),
  true,
);
assert.equal(
  isLegacyMessagePair(contractor, contractorTwo, homeowner, legacyContractors),
  false,
);
assert.equal(
  isLegacyMessagePair(homeowner, outsider, homeowner, legacyContractors),
  false,
);
assert.deepEqual(legacyMessageVisibilityWhere(homeowner, homeowner), {});
assert.deepEqual(legacyMessageVisibilityWhere(contractor, homeowner), {
  OR: [
    { fromUserId: contractor, toUserId: homeowner },
    { fromUserId: homeowner, toUserId: contractor },
  ],
});

const source = (path: string) => fs.readFileSync(path, "utf8");
const routeContracts = [
  [
    "app/api/conversations/route.ts",
    /resolveAuthUser/,
    /requestedUserId !== dbUserId/,
    /senderId: dbUserId/,
  ],
  [
    "app/api/conversations/[id]/route.ts",
    /resolveAuthUser/,
    /dbUserId !== conversation\.homeownerId/,
    /conversationMessage\.deleteMany/,
  ],
  [
    "app/api/conversations/[id]/messages/route.ts",
    /resolveAuthUser/,
    /requestedSender\.id !== dbUserId/,
    /isConversationMessagePair/,
    /senderId: dbUserId/,
    /senderRole === 'contractor' && !conversation\.job\.isSeeded/,
  ],
  [
    "app/api/messages/route.ts",
    /resolveAuthUser/,
    /requestedSender\.id !== dbUserId/,
    /isLegacyMessagePair/,
    /legacyMessageVisibilityWhere/,
    /conversations: \{ none: \{\} \}/,
  ],
  [
    "app/api/messages/mark-read/route.ts",
    /resolveAuthUser/,
    /requestedUser\.id !== dbUserId/,
    /receiverId: dbUserId/,
  ],
  [
    "app/api/messages/unread-count/route.ts",
    /resolveAuthUser/,
    /userId !== dbUserId && userId !== clerkUserId/,
    /receiverId: dbUserId/,
  ],
  [
    "app/api/threads/create/route.ts",
    /resolveAuthUser/,
    /isLegacyThreadParticipant/,
    /logEventServer\("thread_created", dbUserId/,
  ],
  [
    "app/api/threads/[threadId]/messages/route.ts",
    /resolveAuthUser/,
    /isLegacyMessagePair/,
    /legacyMessageVisibilityWhere/,
    /!isThreadParticipant\(legacyThread, dbViewerId\)/,
  ],
  [
    "app/api/threads/[threadId]/route.ts",
    /resolveAuthUser/,
    /thread\.lead\.conversations\.length > 0/,
    /participantIds\.has\(dbUserId\)/,
  ],
  [
    "app/api/typing-indicators/route.ts",
    /resolveAuthUser/,
    /getAccessibleHomeownerId\(threadId, dbUserId\)/,
    /userId: dbUserId === homeownerId/,
  ],
  [
    "app/api/threads/route.ts",
    /currentUser\?\.role === "contractor"[\s\S]*senderId: dbUserId/,
    /contractorId: dbUserId/,
  ],
];

for (const [path, ...checks] of routeContracts) {
  const contents = source(path as string);
  for (const check of checks) {
    assert.match(
      contents,
      check as RegExp,
      `${path} enforces ${String(check)}`,
    );
  }
}

const responseTime = source("lib/responseTime.ts");
test("response-time calculations exclude test acceptances and conversations", async () => {
  const start = new Date("2026-01-01T00:00:00Z");
  const atMinute = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
  const acceptance = (minutes: number, isSeeded: boolean) => ({
    createdAt: atMinute(minutes),
    lead: { createdAt: start, isSeeded },
  });
  const conversation = (minutes: number, isSeeded: boolean) => ({
    job: { isSeeded },
    messages: [
      { senderRole: "homeowner", createdAt: start },
      { senderRole: "contractor", senderId: contractor, createdAt: atMinute(minutes) },
    ],
  });
  const acceptances = [acceptance(10, false), acceptance(1, true)];
  const conversations = [conversation(30, false), conversation(1, true)];
  const database = {
    jobAcceptance: {
      findMany: async (args: { where: { lead?: { isSeeded: boolean } } }) =>
        acceptances.filter((item) => args.where.lead ? item.lead.isSeeded === args.where.lead.isSeeded : true),
    },
    conversation: {
      findMany: async (args: { where: { job?: { isSeeded: boolean } } }) =>
        conversations.filter((item) => args.where.job ? item.job.isSeeded === args.where.job.isSeeded : true),
    },
  };
  const context = vm.createContext({
    exports: {},
    require: (name: string) => {
      assert.equal(name, "@prisma/client");
      return { PrismaClient: class { constructor() { return database; } } };
    },
    console,
  });
  const compiled = ts.transpileModule(responseTime, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInContext(compiled, context);
  const result = await context.exports.calculateContractorResponseTime(contractor);
  assert.equal(result.avgResponseTimeMinutes, 20);
  assert.equal(result.totalResponses, 2);
});

const serverAuth = source("lib/server-auth.ts");
assert.match(
  serverAuth,
  /OR: \[\{ id: clerkId \}, \{ clerkUserId: clerkId \}\]/,
);

const threadMessages = source("app/api/threads/[threadId]/messages/route.ts");
assert.match(threadMessages, /notifyMessageEmail: true, notifyMessageInApp: true/);
assert.match(threadMessages, /prisma\.\$transaction\(async \(tx\) => \{[\s\S]*tx\.conversationMessage\.create[\s\S]*tx\.conversation\.update[\s\S]*toUser\.notifyMessageInApp !== false[\s\S]*tx\.notification\.create[\s\S]*return savedMessage/);
assert.match(threadMessages, /prisma\.\$transaction\(async \(tx\) => \{[\s\S]*tx\.message\.create[\s\S]*toUser\.notifyMessageInApp !== false[\s\S]*tx\.notification\.create[\s\S]*return savedMessage/);
assert.match(threadMessages, /try \{\s*await logEventServer\("message_sent"[\s\S]*catch \(analyticsError\)/);

const chat = source("components/Chat.tsx");
const chatAst = ts.createSourceFile("Chat.tsx", chat, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const callbacks = new Map<string, string>();
function visitChat(node: ts.Node) {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) &&
      node.initializer && ts.isCallExpression(node.initializer) &&
      node.initializer.expression.getText(chatAst) === "useCallback" &&
      node.initializer.arguments[0]) {
    callbacks.set(node.name.text, node.initializer.arguments[0].getText(chatAst));
  }
  ts.forEachChild(node, visitChat);
}
visitChat(chatAst);
assert.ok(callbacks.has("fetchMessages") && callbacks.has("markMessagesRead"));
const compileCallback = (name: string) => ts.transpileModule(`(${callbacks.get(name)})`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText;

test("open conversations retry failed read receipts and update seen status", async () => {
  type TestMessage = { id: string; body: string; readAt: string | null; fromUser: { id: string }; toUser: { id: string } };
  const incoming: TestMessage = { id: "in", body: "hello", readAt: null, fromUser: { id: "other" }, toUser: { id: homeowner } };
  const outgoing: TestMessage = { id: "out", body: "reply", readAt: null, fromUser: { id: homeowner }, toUser: { id: "other" } };
  let payload = [incoming, outgoing];
  let messages: typeof payload = [];
  let patches = 0;
  let events = 0;
  let loadError: string | null = null;
  const context = vm.createContext({
    thread: { id: "thread-1" }, currentUserId: homeowner,
    isSendingRef: { current: false }, fetchingMessagesRef: { current: false }, messageFetchVersionRef: { current: 0 },
    markingReadRef: { current: false }, lastMessageIdRef: { current: null },
    notifyNewMessageRef: { current: () => {} }, getDisplayName: () => "Other",
    setMessages: (update: (previous: typeof payload) => typeof payload) => { messages = update(messages); },
    setLoadError: (value: string | null) => { loadError = value; }, setLoading: () => {},
    fetch: async (_url: string, options?: { method: string }) => {
      if (options?.method === "PATCH") {
        patches++;
        return { ok: patches > 1, status: patches > 1 ? 200 : 503 };
      }
      return { ok: true, json: async () => ({ messages: payload }) };
    },
    window: { dispatchEvent: () => { events++; } },
    CustomEvent: class { constructor(_name: string, _options: unknown) {} },
    process: { env: { NODE_ENV: "test" } }, console: { error: () => {} },
  });
  context.markMessagesRead = vm.runInContext(compileCallback("markMessagesRead"), context);
  const load = vm.runInContext(compileCallback("fetchMessages"), context) as () => Promise<void>;
  await load();
  await new Promise(setImmediate);
  assert.equal(patches, 1);
  assert.equal(events, 0);
  await load();
  await new Promise(setImmediate);
  assert.equal(patches, 2, "unchanged unread results retry the failed receipt");
  assert.equal(events, 1);
  payload = [{ ...incoming, readAt: "read" }, { ...outgoing, readAt: "read" }];
  await load();
  assert.equal(messages[1]?.readAt, "read", "a receipt update is rendered without a new message");
  assert.equal(loadError, null);
});

test("conversation loading errors are visible and recover on retry", async () => {
  let fail = true;
  let error: string | null = null;
  const context = vm.createContext({
    thread: { id: "thread-1" }, currentUserId: homeowner,
    isSendingRef: { current: false }, fetchingMessagesRef: { current: false }, messageFetchVersionRef: { current: 0 },
    lastMessageIdRef: { current: null }, notifyNewMessageRef: { current: () => {} },
    markMessagesRead: () => {}, setMessages: () => {}, setLoading: () => {},
    setLoadError: (value: string | null) => { error = value; },
    fetch: async () => fail ? { ok: false, status: 503 } : { ok: true, json: async () => ({ messages: [] }) },
    process: { env: { NODE_ENV: "test" } }, console: { error: () => {} },
  });
  const load = vm.runInContext(compileCallback("fetchMessages"), context) as () => Promise<void>;
  await load();
  assert.match(error ?? "", /Could not load messages/);
  fail = false;
  await load();
  assert.equal(error, null);
  assert.match(chat, /loadError && \([\s\S]*?role="alert"[\s\S]*?onClick=\{\(\) => void fetchMessages\(\)\}/);
  assert.match(chat, /items\.length === 0 && !loadError/);
  assert.match(source("app/messages/page.tsx"), /<Chat\s+key=\{selectedThread\.id\}/);
});

test("a poll started before sending cannot overwrite the confirmed conversation", async () => {
  let resolveFirst: (value: unknown) => void = () => { throw new Error("Missing resolver"); };
  const first = new Promise((resolve) => { resolveFirst = resolve; });
  let calls = 0;
  let updates = 0;
  const version = { current: 0 };
  const context = vm.createContext({
    thread: { id: "thread-1" }, currentUserId: homeowner,
    isSendingRef: { current: false }, fetchingMessagesRef: { current: false }, messageFetchVersionRef: version,
    lastMessageIdRef: { current: null }, notifyNewMessageRef: { current: () => {} },
    markMessagesRead: () => {}, setMessages: () => { updates++; }, setLoading: () => {}, setLoadError: () => {},
    fetch: async () => {
      calls++;
      return calls === 1 ? first : { ok: true, json: async () => ({ messages: [] }) };
    },
    process: { env: { NODE_ENV: "test" } }, console: { error: () => {} },
  });
  const load = vm.runInContext(compileCallback("fetchMessages"), context) as () => Promise<void>;
  const oldPoll = load();
  await load();
  assert.equal(calls, 1, "overlapping polls are suppressed");
  version.current++;
  resolveFirst({ ok: true, json: async () => ({ messages: [] }) });
  await oldPoll;
  assert.equal(updates, 0, "the older snapshot is discarded");
  await load();
  assert.equal(updates, 1);
});

test("signed-out notification links retain their same-origin destination", async () => {
  const middleware = source("middleware.ts");
  const ast = ts.createSourceFile("middleware.ts", middleware, ts.ScriptTarget.Latest, true);
  let handler: ts.ArrowFunction | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText(ast) === "clerkMiddleware" &&
        node.arguments[0] && ts.isArrowFunction(node.arguments[0])) handler = node.arguments[0];
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(handler);
  const code = ts.transpileModule(`(${handler.getText(ast)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  let target = "";
  const protect = async (options: { unauthenticatedUrl: string }) => { target = options.unauthenticatedUrl; };
  const execute = vm.runInNewContext(code, {
    URL,
    Headers,
    isProtectedRoute: () => true,
    SENSITIVE_CUSTOMER_REVIEW_HEADER: "x-qx-sensitive-customer-review",
    NextResponse: { next: () => ({ headers: new Headers() }) },
  }) as (
    auth: { protect: typeof protect }, req: { url: string; nextUrl: URL },
  ) => Promise<void>;
  const original = new URL("https://www.quotexbert.com/messages?conversationId=conv%2F2&contractorId=contractor");
  await execute({ protect }, { url: original.toString(), nextUrl: original });
  const signIn = new URL(target);
  assert.equal(signIn.pathname, "/sign-in");
  assert.equal(signIn.searchParams.get("redirect_url"), original.toString());
});

console.log("messaging-authorization tests passed");
