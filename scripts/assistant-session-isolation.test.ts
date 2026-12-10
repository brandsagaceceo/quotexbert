import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const source = ts.createSourceFile("AIAssistantPopup.tsx", readFileSync("components/AIAssistantPopup.tsx", "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const wrapper = source.statements.find((node): node is ts.FunctionDeclaration =>
  ts.isFunctionDeclaration(node) && node.name?.text === "AIAssistantPopup");
assert.ok(wrapper);
const code = ts.transpileModule(`${wrapper.getText(source).replace("export default ", "")}\nAIAssistantPopup;`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
}).outputText;

function render(clerkId: string | null, loaded: boolean, signedIn: boolean, authId: string | null, loading: boolean) {
  const component = vm.runInNewContext(code, {
    React,
    useAuth: () => ({ authUser: authId ? { id: authId } : null, isSignedIn: signedIn, authLoading: loading }),
    useClerkAuth: () => ({ userId: clerkId, isLoaded: loaded }),
    AssistantSession: () => React.createElement("span", null, "private conversation"),
  }) as React.ComponentType;
  return renderToStaticMarkup(React.createElement(component));
}

test("the assistant never renders an old account's session during an account switch", () => {
  assert.equal(render("new-user", true, true, "old-user", false), "");
  assert.equal(render("new-user", true, true, "new-user", true), "");
  assert.equal(render(null, false, false, null, false), "");
  assert.match(render("new-user", true, true, "new-user", false), /private conversation/);
});
