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

test("admin navigation appears after authentication and points to real SEO review", () => {
  assert.match(render(null, true).html, /Checking your account/);
  const result = render({ email: "admin@example.invalid" }, false);
  assert.match(result.html, /href="\/admin\/blog\/seo"/);
  assert.match(result.html, /SEO Article Review/);
  assert.doesNotMatch(result.html, /12,450|New kitchen renovation lead posted/);
  assert.deepEqual(result.redirects, []);
});

test("non-admin users are redirected without seeing admin navigation", () => {
  const result = render({ email: "other@example.invalid" }, false);
  assert.doesNotMatch(result.html, /SEO Article Review/);
  assert.deepEqual(result.redirects, ["/"]);
});

test("deployment redirects the legacy admin URL to the real dashboard", () => {
  const config = JSON.parse(readFileSync("vercel.json", "utf8")) as {
    redirects: Array<{ source: string; destination: string }>;
  };
  assert.equal(config.redirects.some((entry) => entry.source === "/admin"), false);
  assert.ok(config.redirects.some(
    (entry) => entry.source === "/admin/dashboard" && entry.destination === "/admin",
  ));
});
