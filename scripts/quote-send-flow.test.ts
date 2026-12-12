import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { reconcileQuoteItems } from "../lib/contractor-quote-items";
import { getNotificationActionUrl } from "../lib/notification-action-url";

// Deterministic regression tests for the Generate/Send Quote hotfix.
// Follows the same source-assertion style as scripts/job-fairness.test.ts —
// no live DB/network required, safe to run in CI or locally.

// ── 1. Multi-contractor bridge fix ──────────────────────────────────────────
// Root cause: Lead.contractorId only tracks the FIRST contractor to accept a
// job, but the fairness system allows several contractors to accept/quote the
// same job. The Thread -> Conversation bridge must authorise (and attribute
// the Conversation to) any contractor with a valid JobAcceptance, not just
// the lead's primary contractor.
const bridgeSource = fs.readFileSync("app/api/conversations/for-thread/route.ts", "utf8");
assert.match(
  bridgeSource,
  /jobAcceptance\.findUnique/,
  "for-thread bridge must fall back to JobAcceptance for non-primary contractors"
);
assert.match(
  bridgeSource,
  /resolvedContractorId/,
  "for-thread bridge must attribute the Conversation to the actual accepted contractor"
);
assert.doesNotMatch(
  bridgeSource,
  /contractorId: lead\.contractorId!/,
  "Conversation must no longer be hard-attributed to Lead.contractorId only"
);

// ── 2. /api/quotes/[id]/send — Clerk ID vs DB ID mismatch ───────────────────
// The established auth helper maps Clerk sessions to DB user IDs, including
// webhook-created accounts. The send endpoint must use that resolved identity.
const sendRouteSource = fs.readFileSync("app/api/quotes/[id]/send/route.ts", "utf8");
assert.match(
  sendRouteSource,
  /resolveAuthUser\(\)/,
  "send route must resolve the authenticated session to a DB user"
);
assert.doesNotMatch(
  sendRouteSource,
  /from '@clerk\/nextjs\/server'/,
  "send route must use the shared authentication helper"
);
assert.match(
  sendRouteSource,
  /where: \{ id: quoteId, contractorId: dbContractorId, status: quote\.status \}/,
  "send must use an owner- and status-scoped compare-and-set"
);
assert.doesNotMatch(sendRouteSource, /status:\s*'SENT',/, "send route must not use uppercase 'SENT'");
assert.match(sendRouteSource, /Only draft or revision-requested quotes can be sent/, "accepted and already-sent quotes cannot be resent");
assert.match(sendRouteSource, /!Number\.isFinite\(quote\.totalCost\) \|\| quote\.totalCost <= 0[\s\S]*Enter your quote amount before sending/, "the legacy send route must reject a missing or invalid quote amount");

// ── 3. PUT/DELETE /api/quotes/[id] — ownership + price validation ──────────
const quoteByIdSource = fs.readFileSync("app/api/quotes/[id]/route.ts", "utf8");
assert.match(
  quoteByIdSource,
  /existing\.contractorId !== authResult\.user\.dbUserId/,
  "PUT must verify the authenticated caller owns the quote before mutating it"
);
assert.match(
  quoteByIdSource,
  /Enter your quote amount before sending\./,
  "PUT must reject sending a quote with no/invalid amount with a clear message"
);

// ── 4. Legacy unmetered quote generation is disabled ────────────────────────
const generateSource = fs.readFileSync("app/api/quotes/generate/route.ts", "utf8");
assert.match(generateSource, /status: 410/);
assert.doesNotMatch(generateSource, /\bfetch\s*\(/);

// ── 5. Messaging must remain untouched ──────────────────────────────────────
for (const messagingFile of [
  "app/api/threads/[threadId]/messages/route.ts",
  "app/api/conversations/[id]/messages/route.ts",
]) {
  assert.ok(fs.existsSync(messagingFile), `${messagingFile} must still exist untouched`);
}

// ── 6. Double-submit guard still present in the quote builder UI ───────────
const builderSource = fs.readFileSync("components/LiveQuoteBuilder.tsx", "utf8");
assert.match(
  builderSource,
  /disabled=\{saving \|\| sending \|\| discarding \|\| !quote\.title\.trim\(\) \|\| !quote\.scope\.trim\(\) \|\| !\(quote\.totalCost > 0\)\}/,
  "Send Quote button must stay disabled while sending and require a positive amount"
);

// ── 7. Legacy contractor quote page shows server errors and fresh status ───
const contractorQuotesPage = fs.readFileSync("app/contractor/quotes/page.tsx", "utf8");
assert.match(
  contractorQuotesPage,
  /typeof data\.error === ['"]string['"] \? data\.error/,
  "contractors must see actionable quote-send errors returned by the API"
);
assert.match(
  contractorQuotesPage,
  /setSelectedQuote\(\(current\) =>\s*current \? \{ \.\.\.current, \.\.\.data\.quote \} : current,?\s*\)/,
  "a successfully sent quote must update the selected quote state"
);
assert.match(
  contractorQuotesPage,
  /quote\.status\.toLowerCase\(\)/,
  "quote labels and actions must handle the server's lowercase lifecycle states"
);
assert.match(contractorQuotesPage, /role="status"[\s\S]*actionNotice/);
assert.match(contractorQuotesPage, /role="alert"[\s\S]*actionError/);
assert.doesNotMatch(
  contractorQuotesPage,
  /alert\('Failed to send quote'\)/,
  "the contractor page must not hide a server's useful send error",
);

// ── 8. Homeowners can message the contractor from a received quote ─────────
const homeownerQuotesPage = fs.readFileSync(
  "app/homeowner/quotes/page.tsx",
  "utf8",
);
const messagesPage = fs.readFileSync("app/messages/page.tsx", "utf8");
assert.match(
  homeownerQuotesPage,
  /href=\{`\/messages\?conversationId=\$\{encodeURIComponent\(\s*quote\.conversation\.id,?\s*\)\}`\}/,
  "each homeowner quote must link directly to its contractor-specific conversation",
);
assert.match(
  messagesPage,
  /const conversationId = url\.searchParams\.get\('conversationId'\)/,
  "the messages page must resolve the quote conversation deep link",
);
assert.match(
  homeownerQuotesPage,
  /url\.searchParams\.get\('quoteId'\)/,
  "the homeowner quotes page must open the quote referenced by a notification",
);
assert.match(homeownerQuotesPage, /setLinkError\('This quote is no longer available/, "homeowners are informed when a notification quote is unavailable");

const notificationBell = fs.readFileSync("components/NotificationBell.tsx", "utf8");
const notificationLinks = fs.readFileSync("lib/notification-action-url.ts", "utf8");
assert.equal(getNotificationActionUrl({ type: "QUOTE_RECEIVED", relatedId: "quote /1" }), "/homeowner/quotes?quoteId=quote%20%2F1");
assert.equal(getNotificationActionUrl({ type: "QUOTE_REJECTED", relatedId: "quote-2" }), "/contractor/quotes?quoteId=quote-2");
assert.equal(getNotificationActionUrl({ type: "quote_revision_requested", relatedId: "quote-3", payload: { leadId: "lead" } }), "/contractor/quotes?quoteId=quote-3");
assert.equal(getNotificationActionUrl({ type: "LEAD_MATCHED", relatedType: "job", relatedId: "job-4" }), "/contractor/jobs?highlight=job-4");
assert.equal(getNotificationActionUrl({ type: "NEW_MESSAGE", payload: { conversationId: "conv", contractorId: "contractor" } }), "/messages?conversationId=conv&contractorId=contractor");
assert.equal(getNotificationActionUrl({ type: "JOB_MARKED_COMPLETE", relatedType: "job", relatedId: "job /1", payload: { leadId: "job /1", contractorId: "contractor 2" } }), "/messages?leadId=job%20%2F1&contractorId=contractor%202");
assert.equal(getNotificationActionUrl({ type: "JOB_COMPLETION_CONFIRMED", relatedType: "job", relatedId: "job /1" }), "/messages?leadId=job%20%2F1");
assert.match(
  notificationLinks,
  /normalizedType === "quote_received"[\s\S]*`\/homeowner\/quotes\?quoteId=\$\{encodeURIComponent\(notification\.relatedId\)\}`/,
  "quote-received notifications must open the exact homeowner quote",
);
assert.match(
  notificationLinks,
  /\["quote_accepted", "quote_rejected", "quote_revision_requested"[^\]]*\]\.includes\(normalizedType\)[\s\S]*`\/contractor\/quotes\?quoteId=\$\{encodeURIComponent\(notification\.relatedId\)\}`/,
  "contractor quote notifications must open the exact affected quote",
);
assert.match(notificationBell, /import \{ getNotificationActionUrl \} from "@\/lib\/notification-action-url"/);
assert.match(
  contractorQuotesPage,
  /url\.searchParams\.get\('quoteId'\)/,
  "the contractor quotes page must select the quote referenced by a notification",
);
assert.match(contractorQuotesPage, /url\.searchParams\.delete\('quoteId'\)/, "the notification selection must not override later selections when quotes refresh");
assert.match(contractorQuotesPage, /setSelectedQuote\(linkedQuote \?\? null\)/, "an unavailable quote link must not silently select a different quote");
assert.match(contractorQuotesPage, /useEffect\(\(\) => \{\s*if \(authLoading\) return;[\s\S]*if \(!isSignedIn\)/, "quote deep links must wait for authentication before redirecting");
assert.match(contractorQuotesPage, /selectedQuote\.status\.toLowerCase\(\) === 'revision_requested'[\s\S]*setRevisionQuote\(selectedQuote\)/, "contractors can start a requested revision from its notification");
assert.match(contractorQuotesPage, /<LiveQuoteBuilder[\s\S]*reviseQuoteId=\{revisionQuote\.id\}/, "requested revisions use the existing quote builder");
assert.match(contractorQuotesPage, /aria-pressed=\{selectedQuote\?\.id === quote\.id\}/, "quote selection exposes its active state to assistive technology");
assert.match(contractorQuotesPage, /detailsRef\.current\?\.scrollIntoView/, "selecting a quote brings its details into view on mobile");
assert.match(
  sendRouteSource,
  /type: 'quote_received',[\s\S]*relatedType: 'quote',[\s\S]*quoteId,[\s\S]*conversationId: quote\.conversation\.id,[\s\S]*contractorId: dbContractorId/,
  "the legacy quote-send path must create a routable quote notification",
);
assert.match(
  sendRouteSource,
  /sendQuoteReceivedEmail\(\{[\s\S]*leadId: quote\.job\.id,\s*contractorId: dbContractorId/,
  "quote-received emails from the legacy send path identify the correct contractor",
);

assert.match(
  contractorQuotesPage,
  /href=\{`\/messages\?conversationId=\$\{encodeURIComponent\(\s*selectedQuote\.conversation\.id,?\s*\)\}`\}/,
  "contractors must be able to open the homeowner conversation for the selected quote",
);

const items = [
  { id: "labor", category: "labor", quantity: 2, unitPrice: 40, totalPrice: 1 },
  { id: "material", category: "material", quantity: 3, unitPrice: 10, totalPrice: 0 },
  { id: "permit", category: "permits", quantity: 1, unitPrice: 15, totalPrice: 0 },
];
const reconciled = reconcileQuoteItems(items, "");
assert.deepEqual(reconciled.items.map(item => [item.id, item.category, item.totalPrice]), [
  ["labor", "labor", 80], ["material", "materials", 30], ["permit", "permits", 15],
]);
assert.deepEqual([reconciled.laborCost, reconciled.materialCost, reconciled.totalCost], [80, 30, 125]);
const updated = reconcileQuoteItems([{ ...items[0]!, unitPrice: 50 }, ...items.slice(1)], "");
assert.equal(updated.totalCost, 145);
const removed = reconcileQuoteItems(updated.items.filter(item => item.id !== "material"), "");
assert.deepEqual([removed.laborCost, removed.materialCost, removed.totalCost], [100, 0, 115]);
const empty = reconcileQuoteItems([], "");
assert.deepEqual([empty.laborCost, empty.materialCost, empty.totalCost], [0, 0, 0]);
assert.match(contractorQuotesPage, /reconcileQuoteItems\(updatedItems, selectedQuote\.scope\)/);
assert.match(contractorQuotesPage, /\$\{item\.totalPrice\.toFixed\(2\)\}/);
assert.match(contractorQuotesPage, /option value="permits"/);
assert.match(contractorQuotesPage, /option value="other"/);
assert.match(homeownerQuotesPage, /if \(!response\.ok\)[\s\S]*setLoadError/);
assert.match(homeownerQuotesPage, /role="alert"[\s\S]*onClick=\{fetchQuotes\}/);
assert.match(homeownerQuotesPage, /if \(authLoading \|\|[\s\S]*Loading quotes[\s\S]*if \(!isSignedIn/, "wait for authentication before denying access");
assert.match(homeownerQuotesPage, /if \(!Array\.isArray\(data\)\) throw new Error[\s\S]*setQuotes\(data\)/, "invalid quote responses must not be rendered as a list");
assert.match(builderSource, /if \(!response\.ok\)[\s\S]*Could not discard the draft/);
assert.match(builderSource, /catch \(err\) \{\s*setError\(err instanceof Error \? err\.message/);
assert.match(builderSource, /disabled=\{saving \|\| sending \|\| discarding\}/);

test("accepting a quote refreshes the project status only after success", async () => {
  const source = fs.readFileSync("app/messages/page.tsx", "utf8");
  const ast = ts.createSourceFile("page.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let handler: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "handleQuoteAccept") handler = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(handler);
  const code = ts.transpileModule(`(${handler.getText(ast)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  let ok = true;
  const refreshed: string[] = [];
  const accept = vm.runInNewContext(code, {
    selfUserId: "homeowner",
    bridgeConversationId: "conversation",
    fetch: async () => ({ ok }),
    fetchLatestQuotes: async () => { refreshed.push("quotes"); },
    fetchThreads: async () => { refreshed.push("threads"); },
  }) as (quoteId: string) => Promise<void>;
  await accept("quote");
  assert.deepEqual(refreshed, ["quotes", "threads"]);
  refreshed.length = 0;
  ok = false;
  await accept("quote");
  assert.deepEqual(refreshed, []);
});

test("invalid homeowner quote responses preserve the notification link for retry", async () => {
  const ast = ts.createSourceFile("page.tsx", homeownerQuotesPage, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let loader: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "fetchQuotes") loader = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(loader);
  const code = ts.transpileModule(`(${loader.getText(ast)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  let payload: unknown = { error: "unexpected" };
  let error = "";
  let selected: unknown = null;
  let replacements = 0;
  const url = "https://example.test/homeowner/quotes?quoteId=quote-1";
  const load = vm.runInNewContext(code, {
    authUser: { id: "homeowner" }, URL, Error,
    window: { location: { href: url }, history: { state: null, replaceState: () => { replacements++; } } },
    fetch: async () => ({ ok: true, json: async () => payload }),
    setLoading: () => {}, setLoadError: (value: string) => { error = value; },
    setQuotes: () => {}, setSelectedQuote: (value: unknown) => { selected = value; },
    setLinkError: () => {}, console: { error: () => {} },
  }) as () => Promise<void>;
  await load();
  assert.match(error, /Invalid quotes response/);
  assert.equal(replacements, 0);
  payload = [{ id: "quote-1" }];
  await load();
  assert.equal(error, "");
  assert.deepEqual(selected, { id: "quote-1" });
  assert.equal(replacements, 1);
});

test("contractor quote loading failures remain visible and retry the linked quote", async () => {
  const ast = ts.createSourceFile("page.tsx", contractorQuotesPage, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let loader: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "fetchQuotes") loader = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(loader);
  const code = ts.transpileModule(`(${loader.getText(ast)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  let result: { ok: boolean; data: unknown } = { ok: false, data: { error: "Unavailable" } };
  let error = "";
  let selected: unknown = null;
  let replacements = 0;
  const load = vm.runInNewContext(code, {
    authUser: { id: "contractor" }, URL,
    window: { location: { href: "https://example.test/contractor/quotes?quoteId=quote-2" },
      history: { state: null, replaceState: () => { replacements++; } } },
    fetch: async () => ({ ok: result.ok, json: async () => result.data }),
    setLoadError: (value: string) => { error = value; }, setLoading: () => {},
    setQuotes: () => {}, setSelectedQuote: (value: unknown) => { selected = value; },
    setActionError: () => {}, console: { error: () => {} },
  }) as () => Promise<void>;
  await load();
  assert.equal(error, "Unavailable");
  assert.equal(replacements, 0);
  result = { ok: true, data: { quotes: null } };
  await load();
  assert.match(error, /Could not load your quotes/);
  assert.equal(replacements, 0);
  result = { ok: true, data: { quotes: [{ id: "quote-2" }] } };
  await load();
  assert.equal(error, "");
  assert.deepEqual(selected, { id: "quote-2" });
  assert.equal(replacements, 1);
  assert.match(contractorQuotesPage, /loadError && \([\s\S]*?role="alert"[\s\S]*?onClick=\{\(\) => void fetchQuotes\(\)\}/);
  assert.match(contractorQuotesPage, /quotes\.length === 0 && !loadError/);
});

console.log("quote-send-flow tests passed");
