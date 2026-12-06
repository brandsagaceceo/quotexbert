// Multi-contractor thread routing regression — a Lead's single shared Thread can
// host messages from several contractors; opening a notification must show the
// SPECIFIC contractor it's about, never silently fall back to the first/primary
// contractor. Source-assertion style (matches scripts/job-fairness.test.ts).
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const notificationBell = fs.readFileSync("components/NotificationBell.tsx", "utf8");
const notificationsPage = fs.readFileSync("app/notifications/page.tsx", "utf8");
const notificationLinks = fs.readFileSync("lib/notification-action-url.ts", "utf8");
const messagesPage = fs.readFileSync("app/messages/page.tsx", "utf8");
const chat = fs.readFileSync("components/Chat.tsx", "utf8");
const putRoute = fs.readFileSync("app/api/quotes/[id]/route.ts", "utf8");
const acceptRoute = fs.readFileSync("app/api/jobs/[id]/accept/route.ts", "utf8");
const threadsRoute = fs.readFileSync("app/api/threads/route.ts", "utf8");
const messagesSendRoute = fs.readFileSync("app/api/threads/[threadId]/messages/route.ts", "utf8");
const emailLib = fs.readFileSync("lib/email.ts", "utf8");

// 1. Both notification UIs share one contractor-aware deep-link resolver.
assert.match(notificationLinks, /payload\.contractorId \|\| payload\.fromUserId/, "notification links prefer payload.contractorId, falling back to fromUserId");
assert.match(notificationLinks, /contractorSuffix/, "notification links append the contractor suffix to deep links");
assert.match(notificationBell, /getNotificationActionUrl/, "NotificationBell uses the shared notification link resolver");
assert.match(notificationsPage, /getNotificationActionUrl/, "notifications/page uses the shared notification link resolver");

// 2. New/revised quote notifications now identify WHICH contractor sent them.
const sentBlock = putRoute.slice(putRoute.indexOf('if (requestedStatus === "sent")'));
assert.match(sentBlock, /contractorId: updatedQuote\.contractorId/, "quote_received notification payload identifies the sending contractor");

// 3. Job-accepted notification identifies WHICH contractor just accepted.
assert.match(acceptRoute, /type: "JOB_ACCEPTED"[\s\S]{0,400}contractorId: dbContractorId/, "JOB_ACCEPTED notification payload identifies the accepting contractor");

// 4. Messages page reads ?contractorId= and threads it through thread selection to Chat.
assert.match(messagesPage, /url\.searchParams\.get\('contractorId'\)/, "messages page reads the contractorId deep-link param");
assert.match(messagesPage, /selectThread\(match, contractorId\)/, "deep links pass the resolved contractorId through");
assert.match(messagesPage, /focusContractorId: deepLinkContractorId/, "Chat receives the focus contractor id from the deep link");

// 5. Chat resolves the displayed contractor from focusContractorId — for the
//    homeowner's view ONLY (a lead always has exactly one homeowner, so the
//    contractor's own view of "otherUser" is never ambiguous and must be untouched).
assert.match(chat, /focusContractorId\?: string/, "Chat accepts an optional focusContractorId prop");
assert.match(chat, /if \(!isHomeowner \|\| !focusContractorId\) return null;/, "the override only ever applies to the homeowner's view");
assert.match(chat, /focusContractorId && focusContractorId !== thread\.lead\.contractor\?\.id\s*\? focusedContractor\s*: thread\.lead\.contractor/, "an unresolved focus never falls back to another contractor");
assert.match(chat, /body: JSON\.stringify\(\{ contractorId: otherUser\.id \}\)/, "hiring uses the contractor displayed in the chat");

// 6. Manual thread-list resolution — the list must not blindly show
//    thread.lead.contractor either. It resolves the contractor implicated by the
//    latest activity (already-fetched last message's sender/recipient), reusing
//    existing message data only — no new model.
assert.match(threadsRoute, /toUser: \{\s*\n\s*include: \{/, "the threads API now also fetches the latest message's toUser (needed to resolve the contractor when the homeowner sent the last message)");
assert.match(messagesPage, /const resolveThreadContractor = \(thread: Thread, myId: string\)/, "a shared resolver determines the contractor for both search-filtering and row display");
assert.match(messagesPage, /if \(last\.fromUser\.id !== myId\) return last\.fromUser;/, "resolves to whoever sent the latest message when it wasn't the homeowner");
assert.match(messagesPage, /if \(last\.toUser && last\.toUser\.id !== myId\) return last\.toUser;/, "resolves to the message recipient when the homeowner sent the latest message");
assert.match(messagesPage, /const otherUser = resolveThreadContractor\(thread, myId\);/, "the row display uses the shared resolver, not a hardcoded thread.lead.contractor");
const getConversationPartnerBlock = messagesPage.slice(
  messagesPage.indexOf("const getConversationPartner = (thread: Thread)"),
  messagesPage.indexOf("const resolveThreadContractor ="),
);
assert.match(getConversationPartnerBlock, /return resolveThreadContractor\(thread, selfUserId\);/, "search filtering uses the same resolver as row display — one consistent rule");
assert.match(messagesPage, /selectThread\(thread, rowFocusContractorId\)/, "clicking a row passes through the row's resolved contractor so Chat shows the same identity");

// 7. Email CTA links now carry the same contractorId routing rule as in-app notifications.
assert.match(emailLib, /sender: \{ name\?: string \| null; id\?: string \}/, "sendNewMessageEmail accepts the sender's DB user id");
assert.match(emailLib, /createMessageReceivedTemplate\(messagePreview, threadId, sender\.name \?\? undefined, jobTitle, recipient\.id, sender\.id\)/, "sendNewMessageEmail passes the sender id through to the template");
assert.match(emailLib, /const ctaHref = `\$\{baseUrl\}\/messages\?threadId=\$\{threadId\}\$\{contractorId \? `&contractorId=\$\{contractorId\}` : ''\}`;/, "message email CTA appends &contractorId= when known");
assert.match(emailLib, /contractorId\?: string;\s*\n\}\): Promise<\{ success: boolean; error\?: any \}> \{\s*\n\s*if \(!resend\) \{\s*\n\s*console\.warn\('\[EMAIL\] RESEND_API_KEY not configured, skipping quote-received email'\);/, "sendQuoteReceivedEmail accepts an optional contractorId param");
assert.match(emailLib, /messages\?leadId=\$\{encodeURIComponent\(leadId\)\}\$\{contractorId \? `&contractorId=\$\{encodeURIComponent\(contractorId\)\}` : ''\}/, "quote-received email CTA appends &contractorId= when known");
assert.match(emailLib, /contractor: \{ id: string; companyName: string; name\?: string \| null \}/, "sendJobAcceptedEmail accepts the contractor's DB user id");
assert.match(emailLib, /messages\?leadId=\$\{encodeURIComponent\(job\.id\)\}&contractorId=\$\{encodeURIComponent\(contractor\.id\)\}/, "job-accepted email CTA now links to the specific job AND contractor (previously a bare /messages link with no context at all)");

// Call sites actually pass the ids through (not just the function signatures).
assert.match(messagesSendRoute, /id: dbFromUserId,/, "the live plain-message send route passes the sender's DB id to the email helper");
assert.match(putRoute, /contractorId: updatedQuote\.contractorId,\s*\n\s*\}\);/, "quote PUT route passes contractorId to the quote-received email");
assert.match(acceptRoute, /id: dbContractorId,\s*\n\s*name: contractor\.name \|\| contractor\.email,/, "job accept route passes the contractor's DB id to the job-accepted email");

// ID safety: every id threaded through this fix is a resolved DB User.id, never a
// raw Clerk id or ContractorProfile id — confirmed by tracing each call site above
// (dbFromUserId / updatedQuote.contractorId / dbContractorId all originate from
// prisma.user lookups or auth resolution, not from ContractorProfile or Clerk ids).

// Protected: normal message creation, mark-as-read, and unread logic are untouched.
assert.match(messagesSendRoute, /tx\.message\.create/, "message creation remains transactional");
assert.match(threadsRoute, /toUserId: \{ in: dbUserIds \},\s*\n\s*readAt: null,/, "unread counting rule is unchanged");

// Manual thread-list clicks resolve the row's own contractor context (only set
// when it differs from the default primary contractor) — no stale/unrelated
// focus contractor leaks in from a previous notification-driven selection.
assert.match(messagesPage, /onClick=\{\(\) => selectThread\(thread, rowFocusContractorId\)\}/, "clicking a thread row passes the row's own resolved contractor context, not a leftover deep-link value");

test("deep links select the exact conversation once and never an unrelated contractor", () => {
  const ast = ts.createSourceFile("page.tsx", messagesPage, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let effect: ts.ArrowFunction | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText(ast) === "useEffect" &&
        node.arguments[0] && ts.isArrowFunction(node.arguments[0]) &&
        node.arguments[0].getText(ast).includes("const conversationId = url.searchParams")) {
      effect = node.arguments[0];
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(effect);
  const code = ts.transpileModule(`(${effect.getText(ast)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const threads = [
    { id: "conv-a", lead: { id: "job", contractor: { id: "a" } } },
    { id: "conv-b", lead: { id: "job", contractor: { id: "b" } } },
  ];
  const run = (query: string) => {
    const location = { href: `https://example.test/messages?${query}` };
    const selections: string[] = [];
    let error: string | null = null;
    let cleared = false;
    const execute = vm.runInNewContext(code, {
      user: { id: "homeowner" }, loading: false, threadsError: null, selfUserId: "homeowner",
      threads, URL, window: { location, history: { state: null, replaceState: (_state: unknown, _title: string, url: URL) => { location.href = url.toString(); } } },
      selectThread: (thread: { id: string }) => { selections.push(thread.id); },
      setSelectedThread: () => { cleared = true; },
      setLinkError: (value: string) => { error = value; },
    }) as () => void;
    execute();
    return { execute, selections, location, get error() { return error; }, get cleared() { return cleared; } };
  };
  const exact = run("conversationId=conv-b&other=keep");
  assert.deepEqual(exact.selections, ["conv-b"]);
  assert.equal(new URL(exact.location.href).searchParams.get("other"), "keep");
  exact.execute();
  assert.deepEqual(exact.selections, ["conv-b"], "polling does not reselect the link");
  const missing = run("conversationId=missing&leadId=job");
  assert.deepEqual(missing.selections, []);
  assert.equal(missing.cleared, true);
  assert.match(missing.error ?? "", /could not be found/);
  const ambiguous = run("leadId=job");
  assert.deepEqual(ambiguous.selections, []);
  assert.match(ambiguous.error ?? "", /ambiguous/);
  const specificLead = run("leadId=job&contractorId=b");
  assert.deepEqual(specificLead.selections, ["conv-b"]);
});

test("hiring targets the displayed contractor and reports failures", async () => {
  const ast = ts.createSourceFile("Chat.tsx", chat, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const expressions = new Map<string, ts.Expression>();
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      expressions.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  const compile = (name: string) => {
    const expression = expressions.get(name);
    assert.ok(expression);
    return ts.transpileModule(`(${expression.getText(ast)})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText;
  };
  const identityContext = {
    isHomeowner: true, focusContractorId: "b", focusedContractor: null,
    thread: { lead: { contractor: { id: "a" }, homeowner: { id: "homeowner" } } },
  };
  assert.equal(vm.runInNewContext(compile("otherUser"), identityContext), null);
  let postedId = "";
  let error: string | null = null;
  let hired = false;
  let success = false;
  const hire = vm.runInNewContext(compile("hireContractor"), {
    isHomeowner: true, otherUser: { id: "b" }, hiringContractor: false,
    thread: { lead: { id: "job", contractor: { id: "a" } } },
    setHiringContractor: () => {}, setHireError: (value: string | null) => { error = value; },
    setLocalLeadStatus: () => {},
    setContractorHired: (value: boolean) => { hired = value; },
    fetch: async (_url: string, options: { body: string }) => {
      postedId = JSON.parse(options.body).contractorId;
      return success ? { ok: true } : { ok: false, json: async () => ({ error: "Already assigned" }) };
    },
    console: { error: () => {} },
  }) as () => Promise<void>;
  await hire();
  assert.equal(postedId, "b");
  assert.equal(error, "Already assigned");
  assert.equal(hired, false);
  success = true;
  await hire();
  assert.equal(hired, true);
  assert.equal(error, null);
});

test("job actions follow the assigned contractor and the latest lifecycle status", () => {
  const ast = ts.createSourceFile("Chat.tsx", chat, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const expressions = new Map<string, ts.Expression>();
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      expressions.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  const names = ["effectiveLeadStatus", "canHireContractor", "isHiredContractor", "isAssignedConversation",
    "canMarkJobComplete", "canConfirmCompletion", "canLeaveReview", "canRateHomeowner"];
  const code = ts.transpileModule(
    `${names.map((name) => {
      const expression = expressions.get(name);
      assert.ok(expression);
      return `const ${name} = ${expression.getText(ast)};`;
    }).join("\n")} ({ ${names.join(", ")} });`,
    { compilerOptions: { target: ts.ScriptTarget.ES2020 } },
  ).outputText;
  const actions = (status: string, isHomeowner: boolean, conversationContractor: string, viewer: string) =>
    vm.runInNewContext(code, {
      localLeadStatus: null, isHomeowner, currentUserId: viewer,
      thread: { lead: { status, contractorId: "a" } },
      otherUser: { id: conversationContractor }, contractorHired: false,
      hasSubmittedReview: false, hasSubmittedHomeownerRating: false,
    });
  assert.equal(actions("open", true, "b", "homeowner").canHireContractor, true);
  assert.equal(actions("assigned", true, "b", "homeowner").canHireContractor, false);
  assert.equal(actions("assigned", false, "homeowner", "a").canMarkJobComplete, true);
  assert.equal(actions("in_progress", false, "homeowner", "a").canMarkJobComplete, true);
  assert.equal(actions("assigned", false, "homeowner", "b").canMarkJobComplete, false);
  assert.equal(actions("in_progress", false, "homeowner", "b").canMarkJobComplete, false);
  assert.equal(actions("pending_completion", true, "a", "homeowner").canConfirmCompletion, true);
  assert.equal(actions("pending_completion", true, "b", "homeowner").canConfirmCompletion, false);
  assert.equal(actions("completed", true, "a", "homeowner").canLeaveReview, true);
  assert.equal(actions("completed", true, "b", "homeowner").canLeaveReview, false);
  assert.match(threadsRoute, /status: conversation\.job\.status,\s*contractorId: conversation\.job\.contractorId/);
  assert.match(messagesPage, /setSelectedThread\(\(current\) =>[\s\S]*thread\.id === current\.id/);
});

test("accepted-quote jobs can enter completion without allowing other contractors", async () => {
  const source = fs.readFileSync("app/api/leads/[id]/mark-complete/route.ts", "utf8");
  const ast = ts.createSourceFile("route.ts", source, ts.ScriptTarget.Latest, true);
  const handler = ast.statements.find((node): node is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(node) && node.name?.text === "POST",
  );
  assert.ok(handler);
  const code = ts.transpileModule(`(${handler.getText(ast).replace(/^export\s+/, "")})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const run = async (status: string, viewer: string) => {
    let updateCount = 0;
    const post = vm.runInNewContext(code, {
      resolveAuthUser: async () => ({ user: { dbUserId: viewer } }),
      prisma: {
        lead: {
          findUnique: async () => ({ id: "job", title: "Job", status, contractorId: "a", homeownerId: "homeowner", isSeeded: false }),
          updateMany: async () => { updateCount++; return { count: 1 }; },
        },
        notification: { create: async () => ({}) },
      },
      NextResponse: { json: (body: unknown, options?: { status: number }) => ({ body, status: options?.status ?? 200 }) },
      console: { error: () => {} },
    }) as (_request: unknown, options: { params: Promise<{ id: string }> }) => Promise<{ status: number }>;
    const response = await post({}, { params: Promise.resolve({ id: "job" }) });
    return { status: response.status, updateCount };
  };
  assert.deepEqual(await run("assigned", "a"), { status: 200, updateCount: 1 });
  assert.deepEqual(await run("in_progress", "a"), { status: 200, updateCount: 1 });
  assert.deepEqual(await run("in_progress", "b"), { status: 403, updateCount: 0 });
  assert.deepEqual(await run("open", "a"), { status: 400, updateCount: 0 });
  assert.deepEqual(await run("completed", "a"), { status: 200, updateCount: 0 });
});

test("concurrent job-completion requests transition and notify only once", async () => {
  const compilePost = (path: string) => {
    const ast = ts.createSourceFile("route.ts", fs.readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
    const handler = ast.statements.find((node): node is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(node) && node.name?.text === "POST",
    );
    assert.ok(handler);
    return ts.transpileModule(`(${handler.getText(ast).replace(/^export\s+/, "")})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText;
  };
  const run = async (confirmation: boolean) => {
    const lead = { id: "job", title: "Job", status: confirmation ? "pending_completion" : "in_progress",
      contractorId: "contractor", homeownerId: "homeowner", isSeeded: false };
    let transitions = 0;
    let notifications = 0;
    let increments = 0;
    let notificationPayload: { leadId: string; contractorId: string } | null = null;
    const leadModel = {
      findUnique: async () => ({ ...lead }),
      updateMany: async ({ where, data }: { where: { status: string }; data: { status: string } }) => {
        if (lead.status !== where.status) return { count: 0 };
        lead.status = data.status;
        transitions++;
        return { count: 1 };
      },
    };
    const prisma = {
      lead: leadModel,
      contractorProfile: { updateMany: async () => { increments++; } },
      notification: { create: async ({ data }: { data: { payload: { leadId: string; contractorId: string } } }) => {
        notifications++;
        notificationPayload = { ...data.payload };
      } },
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
        callback({ lead: leadModel, contractorProfile: prisma.contractorProfile }),
    };
    const code = compilePost(confirmation
      ? "app/api/leads/[id]/confirm-complete/route.ts"
      : "app/api/leads/[id]/mark-complete/route.ts");
    const post = vm.runInNewContext(code, {
      prisma,
      resolveAuthUser: async () => ({ user: { dbUserId: confirmation ? "homeowner" : "contractor" } }),
      NextResponse: { json: (body: { status?: string }, options?: { status: number }) => ({ body, status: options?.status ?? 200 }) },
      console: { error: () => {} },
    }) as (_request: unknown, params: { params: Promise<{ id: string }> }) => Promise<{ status: number; body: { status?: string } }>;
    const params = { params: Promise.resolve({ id: "job" }) };
    const results = await Promise.all([post({}, params), post({}, params)]);
    assert.deepEqual(results.map((result) => result.status), [200, 200]);
    assert.equal(transitions, 1);
    assert.equal(notifications, 1);
    assert.deepEqual(notificationPayload, { leadId: "job", contractorId: "contractor" });
    assert.equal(increments, confirmation ? 1 : 0);
    assert.equal(lead.status, confirmation ? "completed" : "pending_completion");
  };
  await run(false);
  await run(true);
});

test("chat reflects the status returned by an already-completed job", async () => {
  const ast = ts.createSourceFile("Chat.tsx", chat, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let handler: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "markJobComplete") handler = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(handler);
  const code = ts.transpileModule(`(${handler.getText(ast)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  let responseStatus = "completed";
  let localStatus: string | null = null;
  let error: string | null = null;
  const mark = vm.runInNewContext(code, {
    thread: { lead: { id: "job" } }, setMarkingComplete: () => {},
    setLocalLeadStatus: (value: string) => { localStatus = value; },
    setCompletionActionError: (value: string | null) => { error = value; },
    fetch: async () => ({ ok: true, json: async () => ({ status: responseStatus }) }),
  }) as () => Promise<void>;
  await mark();
  assert.equal(localStatus, "completed");
  responseStatus = "unknown";
  await mark();
  assert.match(error ?? "", /Could not confirm the job status/);
});

console.log("multi-contractor-routing tests passed");
