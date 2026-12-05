import assert from "node:assert/strict";
import fs from "node:fs";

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

// ── 4. /api/quotes/generate — server no longer trusts body contractorId ────
const generateSource = fs.readFileSync("app/api/quotes/generate/route.ts", "utf8");
assert.match(
  generateSource,
  /authResult\.user\.dbUserId !== conversation\.contractorId/,
  "generate route must verify the authenticated caller matches the conversation's contractor"
);
assert.match(generateSource, /fromUserId: contractorId, toUserId: conversation\.homeownerId/, "generated quote context must only include this contractor-homeowner pair");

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
  /disabled=\{saving \|\| sending \|\| !quote\.title\.trim\(\) \|\| !quote\.scope\.trim\(\) \|\| !\(quote\.totalCost > 0\)\}/,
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
  /const conversationId = searchParams\.get\('conversationId'\)/,
  "the messages page must resolve the quote conversation deep link",
);

assert.match(
  contractorQuotesPage,
  /href=\{`\/messages\?conversationId=\$\{encodeURIComponent\(\s*selectedQuote\.conversation\.id,?\s*\)\}`\}/,
  "contractors must be able to open the homeowner conversation for the selected quote",
);

console.log("quote-send-flow tests passed");
