import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { CANADIAN_POSTAL_CODE_REGEX } from "../lib/validation/schemas";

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

test("saved-project load failures are shown and a successful retry clears the error", async () => {
  let handler: ts.Expression | undefined;
  const findHandler = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === "fetchProjects") {
      handler = node.initializer;
    }
    ts.forEachChild(node, findHandler);
  };
  findHandler(dashboard);
  assert.ok(handler);
  const handlerCode = ts.transpileModule(`(${handler.getText(source)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  let loadError = "";
  let loadedProjects: unknown = null;
  let succeeding = false;
  const load = vm.runInNewContext(handlerCode, {
    setLoading: () => {},
    setLoadError: (value: string) => { loadError = value; },
    setProjects: (value: unknown) => { loadedProjects = value; },
    fetch: async () => succeeding
      ? { ok: true, json: async () => ({ success: true, savedProjects: [{ id: "p1" }] }) }
      : { ok: false, json: async () => ({ error: "Could not load projects." }) },
    console,
  }) as () => Promise<void>;
  await load();
  assert.equal(loadError, "Could not load projects.");
  assert.equal(loadedProjects, null);
  succeeding = true;
  await load();
  assert.equal(loadError, "");
  assert.deepEqual(loadedProjects, [{ id: "p1" }]);
});

test("editing a private draft uses the existing update API without changing photos", async () => {
  let handler: ts.Expression | undefined;
  const findHandler = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === "handleSaveEdit") {
      handler = node.initializer;
    }
    ts.forEachChild(node, findHandler);
  };
  findHandler(dashboard);
  assert.ok(handler);
  const handlerCode = ts.transpileModule(`(${handler.getText(source)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  let error = "";
  let closed = false;
  const editing = {
    id: "project-1", title: " Updated ", description: " Description ",
    city: " Toronto ", province: " ON ", zipCode: "m5h 2n2",
  };
  const context = {
    editing, CANADIAN_POSTAL_CODE_REGEX,
    setError: (message: string) => { error = message; },
    setMessage: () => {}, setSavingEdit: () => {},
    setEditing: (value: unknown) => { closed = value === null; },
    setProjects: () => {},
    fetch: async (url: string, init: RequestInit) => {
      requests.push({ url, body: JSON.parse(String(init.body)) });
      return { ok: true, json: async () => ({ success: true, savedProject: { id: editing.id } }) };
    },
    console,
  };
  const save = vm.runInNewContext(handlerCode, context) as (event: { preventDefault(): void }) => Promise<void>;
  await save({ preventDefault() {} });
  const request = requests[0];
  assert.ok(request);
  assert.equal(request.url, "/api/saved-projects/project-1");
  assert.equal(request.body.title, "Updated");
  assert.equal(request.body.zipCode, "M5H 2N2");
  assert.equal("photos" in request.body, false);
  assert.equal("status" in request.body, false);
  assert.equal(closed, true);

  editing.zipCode = "bad";
  await save({ preventDefault() {} });
  assert.match(error, /postal code/);
  assert.equal(requests.length, 1);
});
