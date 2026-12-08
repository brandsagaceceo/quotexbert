import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { countUnreadMessages } from "../lib/homeowner-dashboard";

assert.equal(
  countUnreadMessages([{ unreadCount: 2 }, { unreadCount: 3 }]),
  5,
  "dashboard count includes unread messages from every inbox thread",
);
assert.equal(
  countUnreadMessages([
    { unreadCount: 0 },
    {},
    { unreadCount: null },
    { unreadCount: -1 },
  ]),
  0,
  "missing and invalid unread counts do not inflate the dashboard badge",
);

const contractorSource = ts.createSourceFile(
  "page.tsx",
  readFileSync("app/contractor/dashboard/page.tsx", "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
let unreadLoader: ts.Expression | undefined;
function findUnreadLoader(node: ts.Node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(contractorSource) === "fetchUnreadMessages") {
    unreadLoader = node.initializer;
  }
  ts.forEachChild(node, findUnreadLoader);
}
findUnreadLoader(contractorSource);
assert.ok(unreadLoader);
const loaderCode = ts.transpileModule(`(${unreadLoader.getText(contractorSource)})`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText;
let count: number | null = null;
let error = "";
let shouldFail = false;
let requestedUrl = "";
const load = vm.runInNewContext(loaderCode, {
  countUnreadMessages,
  setUnreadMessages: (value: number | null) => { count = value; },
  setUnreadError: (value: string) => { error = value; },
  fetch: async (url: string) => {
    requestedUrl = url;
    return shouldFail
      ? { ok: false }
      : { ok: true, json: async () => ({ threads: [{ unreadCount: 2 }, { unreadCount: 1 }] }) };
  },
  localStorage: { setItem: () => {} },
  console: { error: () => {} },
}) as (userId: string) => Promise<void>;

test("contractor checklist only marks jobs accepted by the current contractor", async () => {
  let dashboardLoader: ts.Expression | undefined;
  function findDashboardLoader(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(contractorSource) === "fetchDashboardData") {
      dashboardLoader = node.initializer;
    }
    ts.forEachChild(node, findDashboardLoader);
  }
  findDashboardLoader(contractorSource);
  assert.ok(dashboardLoader);
  const code = ts.transpileModule(`(${dashboardLoader.getText(contractorSource)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const saved = new Map<string, string>();
  let jobs: Array<{ status: string; acceptedByCurrentContractor?: boolean }> = [
    { status: "claimed", acceptedByCurrentContractor: false },
    { status: "completed" },
  ];
  const loadDashboard = vm.runInNewContext(code, {
    authUser: { id: "contractor-1" },
    fetch: async (url: string) => url.startsWith("/api/jobs")
      ? { ok: true, json: async () => ({ jobs }) }
      : { ok: true, json: async () => ({ success: false }) },
    setContractorProfile: () => {},
    setRecentJobs: () => {},
    setPendingQuotes: () => {},
    setLoading: () => {},
    window: {},
    localStorage: { setItem: (key: string, value: string) => saved.set(key, value) },
    console: { error: () => {} },
  }) as () => Promise<void>;

  await loadDashboard();
  assert.equal(saved.has("checklist_accepted_job"), false);
  jobs = [{ status: "reviewing", acceptedByCurrentContractor: true }];
  await loadDashboard();
  assert.equal(saved.get("checklist_accepted_job"), "1");
});

test("contractor dashboard counts inbox messages and reports failures with retry recovery", async () => {
  await load("contractor 1");
  assert.equal(requestedUrl, "/api/threads?userId=contractor%201");
  assert.equal(count, 3);
  assert.equal(error, "");
  shouldFail = true;
  await load("contractor 1");
  assert.equal(count, null);
  assert.match(error, /Could not load unread messages/);
  shouldFail = false;
  await load("contractor 1");
  assert.equal(count, 3);
  assert.equal(error, "");
});
