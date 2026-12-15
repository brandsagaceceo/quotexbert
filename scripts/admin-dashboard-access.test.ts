import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const source = ts.createSourceFile(
  "page.tsx",
  readFileSync(path.join(process.cwd(), "app", "admin", "page.tsx"), "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const dashboard = source.statements.find(
  (node): node is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(node) && node.name?.text === "AdminDashboard",
);
assert.ok(dashboard);
const code = ts.transpileModule(
  `${dashboard.getText(source).replace("export default ", "")}\nAdminDashboard;`,
  { compilerOptions: { target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } },
).outputText;

function render(authUser: { email: string } | null, authLoading: boolean) {
  const redirects: string[] = [];
  const icon = () => null;
  const Component = vm.runInNewContext(code, {
    React,
    ADMIN_EMAILS: ["admin@example.invalid"],
    useAuth: () => ({ authUser, authLoading }),
    useRouter: () => ({ push: (url: string) => redirects.push(url) }),
    useEffect: (effect: () => void) => effect(),
    Link: ({ href, children }: { href: string; children: React.ReactNode }) =>
      React.createElement("a", { href }, children),
    LoadingState: () => React.createElement("p", null, "Checking your account"),
    ChartBarIcon: icon, UserGroupIcon: icon, BriefcaseIcon: icon,
    CurrencyDollarIcon: icon, EyeIcon: icon, Cog6ToothIcon: icon,
  }) as React.ComponentType;
  return { html: renderToStaticMarkup(React.createElement(Component)), redirects };
}

test("admin navigation exposes existing production management pages after authentication", () => {
  assert.match(render(null, true).html, /Checking your account/);
  const result = render({ email: "admin@example.invalid" }, false);
  assert.match(result.html, /href="\/admin\/blog\/seo"/);
  assert.match(result.html, /SEO &amp; Blog Studio/);
  assert.match(result.html, /href="\/admin\/inspiration"/);
  assert.match(result.html, /Inspiration Feed Moderation/);
  assert.match(result.html, /href="\/admin\/affiliates"/);
  assert.match(result.html, /Affiliate Products/);
  assert.match(result.html, /href="\/admin\/diagnostics"/);
  assert.match(result.html, /href="\/admin\/revenue"/);
  assert.match(result.html, /Revenue Management Centre/);
  assert.doesNotMatch(result.html, /12,450|New kitchen renovation lead posted/);
  assert.deepEqual(result.redirects, []);
});

test("non-admin users are redirected without seeing admin navigation", () => {
  const result = render({ email: "other@example.invalid" }, false);
  assert.doesNotMatch(result.html, /SEO &amp; Blog Studio/);
  assert.deepEqual(result.redirects, ["/"]);
});

test("the Studio blocks discarding or approving unsaved edits", async () => {
  const studio = ts.createSourceFile(
    "studio.tsx",
    readFileSync(path.join(process.cwd(), "app", "admin", "blog", "seo", "page.tsx"), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const handlers = new Map<string, ts.FunctionDeclaration>();
  function visit(node: ts.Node) {
    if (ts.isFunctionDeclaration(node) && node.name) handlers.set(node.name.text, node);
    ts.forEachChild(node, visit);
  }
  visit(studio);
  const start = handlers.get("startEditing");
  const action = handlers.get("setArticleStatus");
  assert.ok(start && action);
  const compile = (handler: ts.FunctionDeclaration, context: object) =>
    vm.runInNewContext(
      ts.transpileModule(`(${handler.getText(studio)})`, {
        compilerOptions: { target: ts.ScriptTarget.ES2020 },
      }).outputText,
      context,
    );
  let changed = false;
  compile(start, {
    dirty: true, window: { confirm: () => false },
    setSelectedId: () => { changed = true; },
  })({ id: "another" });
  assert.equal(changed, false);
  let error = "";
  let attemptedAction = false;
  await compile(action, {
    dirty: true, selectedId: "draft", setError: (value: string) => { error = value; },
    performAction: () => { attemptedAction = true; },
  })("draft", "approve");
  assert.match(error, /Save your edits/);
  assert.equal(attemptedAction, false);
});

test("deployment redirects the legacy admin URL to the real dashboard", () => {
  const config = JSON.parse(readFileSync("vercel.json", "utf8")) as {
    redirects: Array<{ source: string; destination: string }>;
  };
  assert.equal(config.redirects.some((entry) => entry.source === "/admin"), false);
  assert.ok(config.redirects.some(
    (entry) => entry.source === "/admin/dashboard" && entry.destination === "/admin",
  ));
  const legacyPage = ts.createSourceFile(
    "blog.tsx",
    readFileSync(path.join(process.cwd(), "app", "admin", "blog", "page.tsx"), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const redirectPage = legacyPage.statements.find(
    (node): node is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(node) && node.name?.text === "BlogStudioRedirect",
  );
  assert.ok(redirectPage);
  let destination = "";
  const renderRedirect = vm.runInNewContext(
    ts.transpileModule(`(${redirectPage.getText(legacyPage).replace("export default ", "")})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText,
    { redirect: (url: string) => { destination = url; } },
  );
  renderRedirect();
  assert.equal(destination, "/admin/blog/seo");
});
