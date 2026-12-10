import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = ts.createSourceFile("EstimatorMain.tsx", readFileSync("components/EstimatorMain.tsx", "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const component = source.statements.find((node): node is ts.FunctionDeclaration =>
  ts.isFunctionDeclaration(node) && node.name?.text === "EstimatorMain");
assert.ok(component?.body);
const handler = component.body.statements.find((node): node is ts.VariableStatement =>
  ts.isVariableStatement(node) && node.declarationList.declarations.some((declaration) => declaration.name.getText(source) === "handleSubmit"));
assert.ok(handler);
const code = ts.transpileModule(`${handler.getText(source)}\nhandleSubmit;`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText;

test("failed estimator requests do not create a fabricated estimate", async () => {
  for (const fetch of [
    async () => { throw new Error("offline"); },
    async () => ({ ok: false, json: async () => ({ error: "Unavailable", totals: { total_low: 1 } }) }),
  ]) {
    let completed = 0;
    let error = "";
    const handleSubmit = vm.runInNewContext(code, {
      isSignedIn: true, isBlocked: false, visibleDescription: "Kitchen renovation",
      projectType: "Kitchen", postalCode: "", photos: [], userId: "owner-1",
      setError: (value: string) => { error = value; }, setGuestMessage: () => {},
      setIsLoading: () => {}, setLoadingStage: () => {},
      onEstimateComplete: () => { completed++; },
      fetch, AbortController, setTimeout, clearTimeout,
      console: { error: () => {} },
    }) as (event: { preventDefault: () => void }) => Promise<void>;
    await handleSubmit({ preventDefault: () => {} });
    assert.equal(completed, 0);
    assert.ok(error);
  }
});
