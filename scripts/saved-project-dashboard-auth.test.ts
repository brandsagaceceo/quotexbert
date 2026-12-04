import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const source = ts.createSourceFile(
  "page.tsx",
  readFileSync("app/homeowner/saved-projects/page.tsx", "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const dashboard = source.statements.find(
  (node): node is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(node) && node.name?.text === "SavedProjectsPage",
);
assert.ok(dashboard);
const code = ts.transpileModule(
  `${dashboard.getText(source).replace("export default ", "")}\nSavedProjectsPage;`,
  { compilerOptions: { target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } },
).outputText;

function render(authLoading: boolean, isSignedIn: boolean, role: string | null) {
  const redirects: string[] = [];
  const requests: string[] = [];
  const effects: Array<() => void> = [];
  const Component = vm.runInNewContext(code, {
    React,
    useAuth: () => ({
      authLoading,
      isSignedIn,
      authUser: role ? { role } : null,
    }),
    useRouter: () => ({ push: (url: string) => redirects.push(url) }),
    useState: (initial: unknown) => [initial, () => {}],
    useEffect: (effect: () => void) => effects.push(effect),
    fetch: (url: string) => {
      requests.push(url);
      return Promise.resolve({
        json: async () => ({ success: true, savedProjects: [] }),
      });
    },
  }) as React.ComponentType;
  renderToStaticMarkup(React.createElement(Component));
  effects.forEach((effect) => effect());
  return { redirects, requests };
}

test("saved projects wait for Clerk before redirecting or loading", () => {
  const result = render(true, false, null);
  assert.deepEqual(result.redirects, []);
  assert.deepEqual(result.requests, []);
});

test("saved projects load for homeowners and deny other sessions", () => {
  assert.deepEqual(render(false, true, "homeowner").requests, [
    "/api/saved-projects",
  ]);
  assert.deepEqual(render(false, false, null).redirects, ["/sign-in"]);
  assert.deepEqual(render(false, true, "contractor").redirects, ["/"]);
});
