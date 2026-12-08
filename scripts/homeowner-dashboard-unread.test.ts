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
    if (ts.isVariableDeclaration(node) && node.name.getText(contractorSource) === "fetchRecentJobs") {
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
    fetch: async () => ({ ok: true, json: async () => ({ jobs }) }),
    setRecentJobs: () => {},
    setJobsLoading: () => {},
    setJobsError: () => {},
    setJobsAuthError: () => {},
    jobsRequestId: { current: 0 },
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

test("dashboard distinguishes empty jobs from errors and retries successfully", async () => {
  let jobsLoader: ts.Expression | undefined;
  function findJobsLoader(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(contractorSource) === "fetchRecentJobs") {
      jobsLoader = node.initializer;
    }
    ts.forEachChild(node, findJobsLoader);
  }
  findJobsLoader(contractorSource);
  assert.ok(jobsLoader);
  const code = ts.transpileModule(`(${jobsLoader.getText(contractorSource)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  let jobs: unknown[] = [{ id: "old" }];
  let error = "";
  let loading = false;
  let authError = false;
  let storageFails = false;
  let fetcher: () => Promise<Response> = async () => Response.json({ jobs: [] });
  const logged: unknown[] = [];
  const loadJobs = vm.runInNewContext(code, {
    authUser: { id: "contractor 1" },
    fetch: () => fetcher(),
    setRecentJobs: (value: unknown[]) => { jobs = value; },
    setJobsError: (value: string) => { error = value; },
    setJobsLoading: (value: boolean) => { loading = value; },
    setJobsAuthError: (value: boolean) => { authError = value; },
    jobsRequestId: { current: 0 },
    window: {},
    localStorage: { setItem: () => { if (storageFails) throw new Error("storage unavailable"); } },
    console: { error: (...args: unknown[]) => logged.push(args) },
  }) as () => Promise<void>;

  await loadJobs();
  assert.equal(error, "");
  assert.equal(jobs.length, 0);
  assert.equal(loading, false);
  for (const [failure, expected, isAuth] of [
    [async () => new Response(null, { status: 500 }), /couldn't load jobs/i, false],
    [async () => { throw new Error("offline"); }, /couldn't load jobs/i, false],
    [async () => new Response(null, { status: 401 }), /sign in again/i, true],
    [async () => new Response(null, { status: 403 }), /account can't access/i, false],
    [async () => Response.json({ jobs: null }), /couldn't load jobs/i, false],
    [async () => new Response("not JSON"), /couldn't load jobs/i, false],
  ] satisfies Array<[() => Promise<Response>, RegExp, boolean]>) {
    fetcher = failure;
    await loadJobs();
    assert.match(error, expected);
    assert.equal(authError, isAuth);
    assert.equal(jobs.length, 0);
    assert.equal(loading, false);
    fetcher = async () => Response.json({ jobs: [{ id: "new" }] });
    await loadJobs();
    assert.equal(error, "");
    assert.equal(authError, false);
    assert.deepEqual(jobs, [{ id: "new" }]);
  }
  assert.equal(logged.length, 6);
  let resolveOld: (response: Response) => void = () => { throw new Error("Not initialized"); };
  fetcher = () => new Promise<Response>((resolve) => { resolveOld = resolve; });
  const oldRequest = loadJobs();
  fetcher = async () => Response.json({ jobs: [{ id: "latest" }] });
  await loadJobs();
  resolveOld(new Response(null, { status: 500 }));
  await oldRequest;
  assert.equal(error, "");
  assert.deepEqual(jobs, [{ id: "latest" }]);
  storageFails = true;
  fetcher = async () => Response.json({ jobs: [{ acceptedByCurrentContractor: true }] });
  await loadJobs();
  assert.equal(error, "");
  assert.equal(jobs.length, 1);
  assert.equal(logged.length, 7);
  assert.match(contractorSource.text, /!jobsLoading && !jobsError && recentJobs\.length === 0/);
  assert.match(contractorSource.text, /role="alert"[\s\S]*onClick=\{\(\) => void fetchRecentJobs\(\)\}/);
  assert.match(contractorSource.text, /jobsAuthError && \([\s\S]*href="\/sign-in"/);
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
