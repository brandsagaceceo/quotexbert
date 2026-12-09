import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { fetchUserRole } from "../lib/hooks/fetchUserRole";

test("concurrent role lookups share only in-flight requests for the same user", async () => {
  const originalFetch = globalThis.fetch;
  const resolvers: Array<(response: Response) => void> = [];
  let requests = 0;
  globalThis.fetch = () => {
    requests++;
    return new Promise<Response>((resolve) => resolvers.push(resolve));
  };
  const response = (role: string) => new Response(JSON.stringify({ role }), { status: 200 });

  try {
    const first = fetchUserRole("clerk-a");
    const sameUser = fetchUserRole("clerk-a");
    const otherUser = fetchUserRole("clerk-b");
    assert.equal(requests, 2);
    resolvers[0]?.(response("contractor"));
    resolvers[1]?.(response("homeowner"));
    assert.equal((await first).role, "contractor");
    assert.equal((await sameUser).role, "contractor");
    assert.equal((await otherUser).role, "homeowner");

    const fresh = fetchUserRole("clerk-a");
    assert.equal(requests, 3);
    resolvers[2]?.(response("homeowner"));
    assert.equal((await fresh).role, "homeowner");

    const failed = fetchUserRole("clerk-a");
    resolvers[3]?.(new Response("failure", { status: 500 }));
    await assert.rejects(failed, /HTTP 500/);
    const retry = fetchUserRole("clerk-a");
    assert.equal(requests, 5);
    resolvers[4]?.(response("contractor"));
    assert.equal((await retry).role, "contractor");
    const invalid = fetchUserRole("clerk-a");
    resolvers[5]?.(response("invalid"));
    await assert.rejects(invalid, /Invalid user role response/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a late role response cannot restore an old account", async () => {
  const source = fs.readFileSync("lib/hooks/useAuth.ts", "utf8");
  const ast = ts.createSourceFile("useAuth.ts", source, ts.ScriptTarget.Latest, true);
  let callback: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText(ast) === "useEffect" &&
        node.arguments[0]?.getText(ast).includes("loadUserRole")) callback = node.arguments[0];
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(callback);
  const code = ts.transpileModule(`(${callback.getText(ast)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const resolvers = new Map<string, (value: { role: string }) => void>();
  const updates: Array<string | null> = [];
  const loading: boolean[] = [];
  const context = {
    clerkUser: { id: "a", publicMetadata: {}, fullName: "A", imageUrl: "" },
    isLoaded: true,
    prevClerkIdRef: { current: null },
    fetchUserRole: (id: string) => new Promise(resolve => resolvers.set(id, resolve)),
    setAuthUser: (user: { id: string } | null) => updates.push(user?.id ?? null),
    setRoleLoading: (value: boolean) => loading.push(value),
    console,
  };
  const effect = vm.runInNewContext(code, context) as () => () => void;
  const cancelA = effect();
  cancelA();
  context.clerkUser = { id: "b", publicMetadata: {}, fullName: "B", imageUrl: "" };
  const cancelB = effect();
  resolvers.get("b")?.({ role: "homeowner" });
  await new Promise<void>(resolve => setImmediate(resolve));
  resolvers.get("a")?.({ role: "contractor" });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(updates[updates.length - 1], "b");
  assert.deepEqual(loading, [true, true, false]);
  cancelB();
});
