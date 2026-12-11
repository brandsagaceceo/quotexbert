import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { normalizeQuoteDraft } from "../lib/quote-validation";
import { POST as legacyGenerate } from "../app/api/quotes/generate/route";

const source = ts.createSourceFile("LiveQuoteBuilder.tsx", readFileSync("components/LiveQuoteBuilder.tsx", "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const component = source.statements.find((node): node is ts.FunctionDeclaration =>
  ts.isFunctionDeclaration(node) && node.name?.text === "LiveQuoteBuilder");
assert.ok(component?.body);
const statements = component.body.statements.filter((node): node is ts.VariableStatement =>
  ts.isVariableStatement(node) && node.declarationList.declarations.some((item) =>
    ["createManualQuote", "openApprovedDraft"].includes(item.name.getText(source))));
assert.equal(statements.length, 2);
const code = ts.transpileModule(`${statements.map((item) => item.getText(source)).join("\n")}\n({ createManualQuote, openApprovedDraft });`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText;

async function main() {
  const unavailable = await legacyGenerate();
  assert.equal(unavailable.status, 410);
  assert.match((await unavailable.json()).error, /manual draft.*approval/i);
  const requests: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];
  const quotes: Array<{ id: string }> = [];
  const context = {
    conversationId: "conversation", jobId: "job", jobTitle: "Kitchen",
    isMarketplaceTestJob: false, autoDraftPrefill: null,
    MANUAL_SCOPE_PLACEHOLDER: "Enter the scope of work before sending.",
    setGenerating: () => {}, setError: (message: string | null) => { if (message) throw new Error(message); },
    setQuote: (value: { id: string }) => { quotes.push(value); },
    fetch: async (url: string, init?: RequestInit) => {
      requests.push({ url, method: init?.method ?? "GET", ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      return url === "/api/quotes"
        ? { ok: true, json: async () => ({ quote: { id: "manual", items: [] } }) }
        : { ok: true, json: async () => ({ id: "approved", items: [] }) };
    },
  };
  const handlers = vm.runInNewContext(code, context) as { createManualQuote: () => Promise<void>; openApprovedDraft: (id: string) => Promise<void> };
  await handlers.createManualQuote();
  assert.equal(quotes[0]?.id, "manual");
  assert.equal(requests[0]?.url, "/api/quotes");
  assert.equal(requests[0]?.body?.totalCost, 0);
  assert.equal(requests[0]?.body?.scope, context.MANUAL_SCOPE_PLACEHOLDER);
  await handlers.openApprovedDraft("approved");
  assert.equal(quotes[1]?.id, "approved");
  assert.equal(requests[1]?.url, "/api/quotes/approved");
  assert.ok(requests.every((item) => !item.url.includes("/generate")));
  const normalized = normalizeQuoteDraft({ totalCost: 1000, laborCost: 0, materialCost: 0, items: [] });
  assert.equal(normalized.totalCost, 1000);
  assert.equal(normalized.laborCost, 0);
  assert.equal(normalized.materialCost, 0);
  console.log("Manual quote drafts are free, reviewable and do not invent a cost breakdown");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
