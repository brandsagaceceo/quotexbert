import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const source = ts.createSourceFile(
  "page.tsx",
  readFileSync("app/homeowner/dashboard/page.tsx", "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const dashboard = source.statements.find(
  (node): node is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(node) && node.name?.text === "HomeownerDashboard",
);
assert.ok(dashboard);
const code = ts.transpileModule(
  `${dashboard.getText(source).replace("export default ", "")}\nHomeownerDashboard;`,
  { compilerOptions: { target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } },
).outputText;

async function render(
  authLoading: boolean,
  isSignedIn: boolean,
  role: string | null,
  scenario: "success" | "unauthorized" | "malformed" = "success",
) {
  const redirects: string[] = [];
  const requests: string[] = [];
  const effects: Array<() => void> = [];
  const updates: unknown[] = [];
  const icon = () => null;
  const Component = vm.runInNewContext(code, {
    React,
    useAuth: () => ({ authLoading, isSignedIn, authUser: role ? { role, id: "owner" } : null }),
    useRouter: () => ({ push: (url: string) => redirects.push(url) }),
    useState: (initial: unknown) => [initial, (value: unknown) => updates.push(value)],
    useEffect: (effect: () => void) => effects.push(effect),
    Link: ({ href, children }: { href: string; children: React.ReactNode }) =>
      React.createElement("a", { href }, children),
    Home: icon, FileText: icon, Briefcase: icon, MessageSquare: icon,
    CheckCircle2: icon, Camera: icon, TrendingUp: icon, Clock: icon, BookOpen: icon,
    countUnreadMessages: (threads: Array<{ unreadCount?: number }>) =>
      threads.reduce((total, thread) => total + (thread.unreadCount ?? 0), 0),
    fetch: async (url: string) => {
      requests.push(url);
      return {
        ok: scenario !== "unauthorized" || !url.startsWith("/api/homeowner/jobs"),
        json: async () => url.startsWith("/api/homeowner/jobs") ? (scenario === "malformed" ? { jobs: [] } : [{ status: "open" }]) :
          url.startsWith("/api/threads") ? { threads: [{ unreadCount: 1 }] } :
          url.startsWith("/api/ai-estimates") ? { success: true, estimates: [{}, {}] } :
          { success: true, savedProjects: [{}] },
      };
    },
    console: { error: () => {} },
  }) as React.ComponentType;
  const html = renderToStaticMarkup(React.createElement(Component));
  effects.forEach((effect) => effect());
  await new Promise<void>((resolve) => setImmediate(resolve));
  return { redirects, requests, html, updates };
}

test("homeowner dashboard waits for auth and keeps non-homeowner redirects", async () => {
  const loading = await render(true, false, null);
  assert.deepEqual(loading.redirects, []);
  assert.deepEqual(loading.requests, []);
  assert.deepEqual((await render(false, false, null)).redirects, ["/sign-in"]);
  const contractor = await render(false, true, "contractor");
  assert.deepEqual(contractor.redirects, ["/"]);
  assert.deepEqual(contractor.requests, []);
});

test("dashboard links estimates and private projects to their existing pages", async () => {
  const result = await render(false, true, "homeowner");
  assert.ok(result.requests.includes("/api/ai-estimates"));
  assert.ok(result.requests.includes("/api/saved-projects"));
  assert.match(result.html, /href="\/homeowner\/estimates"[^>]*>[\s\S]*?My Saved Estimates/);
  assert.match(result.html, /href="\/homeowner\/saved-projects"[^>]*>[\s\S]*?My Saved Projects/);
  assert.match(result.html, /href="\/homeowner\/quotes"[^>]*>[\s\S]*?Compare Contractor Quotes/);
  assert.match(result.html, /href="\/visualizer"[^>]*>[\s\S]*?Photo Renovation Visualizer/);
  const stats = result.updates.find((value) => value && typeof value === "object") as {
    savedEstimates: number; savedProjects: number; postedJobs: number; unreadMessages: number;
  };
  assert.equal(stats.savedEstimates, 2);
  assert.equal(stats.savedProjects, 1);
  assert.equal(stats.postedJobs, 1);
  assert.equal(stats.unreadMessages, 1);
});

test("dashboard rejects unauthorized and malformed jobs responses", async () => {
  for (const scenario of ["unauthorized", "malformed"] as const) {
    const result = await render(false, true, "homeowner", scenario);
    assert.ok(result.updates.includes("Could not load dashboard counts. Refresh to try again."));
    assert.equal(result.updates.some((value) => value && typeof value === "object"), false);
  }
});
