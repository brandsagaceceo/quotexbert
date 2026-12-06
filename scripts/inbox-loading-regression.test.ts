import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const inboxRoute = fs.readFileSync("app/api/threads/route.ts", "utf8");

// Conversation rows and legacy Thread rows have different unread-count shapes.
// The response normalizer must handle both without dereferencing a missing _count.
assert.match(
  inboxRoute,
  /unreadCount: t\.unreadCount \?\? t\._count\?\.messages \?\? 0/,
  "mixed Conversation and legacy Thread rows normalize unread counts safely",
);
assert.match(inboxRoute, /prisma\.conversation\.findMany/, "homeowner and contractor inboxes include isolated Conversations");
assert.match(inboxRoute, /where: currentUser\?\.role === "contractor"\s*\n\s*\? \{ contractorId: dbUserId \}\s*\n\s*: \{ homeownerId: dbUserId \}/, "each role is restricted to its own Conversation participant field");
assert.match(inboxRoute, /conversations: \{ none: \{\} \}/, "legacy Threads are only used when no isolated Conversation exists");
assert.doesNotMatch(inboxRoute, /unreadCount: t\._count\.messages,/, "inbox no longer assumes every row has a legacy _count relation");

test("inbox refresh validates responses and updates the open conversation", async () => {
  const source = fs.readFileSync("app/messages/page.tsx", "utf8");
  const ast = ts.createSourceFile("page.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let loader: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "fetchThreads") loader = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(loader);
  const code = ts.transpileModule(`(${loader.getText(ast)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  let payload: unknown = { threads: {}, selfUserId: "homeowner" };
  let selected = { id: "conv", lead: { status: "assigned" } };
  let error: string | null = null;
  let updated = false;
  const load = vm.runInNewContext(code, {
    user: { id: "homeowner" }, process: { env: { NODE_ENV: "test" } },
    fetch: async () => ({ ok: true, json: async () => payload }),
    setLoading: () => {}, setThreadsError: (value: string | null) => { error = value; },
    setThreads: () => { updated = true; }, setSelfUserId: () => {},
    setSelectedThread: (update: (value: typeof selected) => typeof selected) => { selected = update(selected); },
    console: { error: () => {} },
  }) as () => Promise<void>;
  await load();
  assert.equal(updated, false);
  assert.match(error ?? "", /Could not load conversations/);
  payload = { threads: [{ id: "conv", lead: { status: "completed" } }], selfUserId: "homeowner" };
  await load();
  assert.equal(error, null);
  assert.equal(selected.lead.status, "completed");
});

console.log("inbox-loading regression tests passed");