import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.createSourceFile("page.tsx", readFileSync("app/ai-quote/page.tsx", "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const page = source.statements.find((node): node is ts.FunctionDeclaration =>
  ts.isFunctionDeclaration(node) && node.name?.text === "AIQuotePage");
assert.ok(page?.body);
const handler = page.body.statements.find((node): node is ts.VariableStatement =>
  ts.isVariableStatement(node) && node.declarationList.declarations.some((item) => item.name.getText(source) === "generateQuote"));
assert.ok(handler);
const code = ts.transpileModule(`${handler.getText(source)}\ngenerateQuote;`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText;

async function main() {
  for (const approve of [false, true]) {
    const calls: Array<Record<string, unknown>> = [];
    let text = "";
    let credits = "";
    let confirmation = "";
    const context = {
      formData: { projectType: "Kitchen", description: "Cabinets", companyName: "Example" },
      setLoading: () => {}, setEditing: () => {}, setFollowUpQuestions: () => {},
      setGeneratedQuote: (value: string) => { text = value; },
      setCreditSummary: (value: string) => { credits = value; },
      toast: { warning: () => {}, info: () => {}, success: () => {}, error: (message: string) => { throw new Error(message); } },
      crypto: { randomUUID: () => "same-request" },
      window: { confirm: (message: string) => { confirmation = message; return approve; } },
      fetch: async (_url: string, init: RequestInit) => {
        calls.push(JSON.parse(String(init.body)));
        return calls.length === 1
          ? { ok: false, json: async () => ({ code: "AI_APPROVAL_REQUIRED", maxCredits: 5 }) }
          : { ok: true, json: async () => ({ success: true, quote: "<script>unsafe</script>", chargedAiCredits: 3, remainingAiCredits: 7 }) };
      },
    };
    const generateQuote = vm.runInNewContext(code, context) as () => Promise<void>;
    await generateQuote();
    assert.match(confirmation, /5 AI credits/);
    assert.match(confirmation, /customer details/);
    assert.equal(calls.length, approve ? 2 : 1);
    if (approve) {
      assert.equal(calls[1]?.approvedMaxCredits, 5);
      assert.equal(calls[1]?.requestId, calls[0]?.requestId);
      assert.equal(text, "<script>unsafe</script>");
      assert.match(credits, /3 AI credits charged; 7 remaining/);
    }
  }
  const pageText = source.getFullText();
  assert.ok(!pageText.includes("dangerouslySetInnerHTML"));
  assert.ok(pageText.includes("content.textContent = generatedQuote"));
  console.log("Quote draft UI requires approval and treats generated text as text");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
