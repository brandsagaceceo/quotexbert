import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = fs.readFileSync("components/MobileBottomNav.tsx", "utf8");
const ast = ts.createSourceFile("MobileBottomNav.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

function effectContaining(text: string) {
  let effect: ts.CallExpression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText(ast) === "useEffect" &&
        node.arguments[0]?.getText(ast).includes(text)) effect = node;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(effect, `effect containing ${text} exists`);
  const callback = effect.arguments[0];
  const dependencies = effect.arguments[1];
  assert.ok(callback);
  assert.ok(dependencies);
  const code = ts.transpileModule(`(${callback.getText(ast)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  return { code, dependencies: dependencies.getText(ast) };
}

test("viewport changes enable mobile polling and unsubscribe on cleanup", () => {
  const { code } = effectContaining("window.matchMedia");
  let listener: (() => void) | undefined;
  const media = {
    matches: true,
    addEventListener: (_: string, callback: () => void) => { listener = callback; },
    removeEventListener: (_: string, callback: () => void) => {
      assert.equal(callback, listener);
      listener = undefined;
    },
  };
  const states: boolean[] = [];
  const effect = vm.runInNewContext(code, {
    window: { matchMedia: (query: string) => {
      assert.equal(query, "(min-width: 48rem)");
      return media;
    } },
    setIsMobile: (value: boolean) => states.push(value),
  }) as () => () => void;
  const cleanup = effect();
  media.matches = false;
  assert.ok(listener);
  listener();
  media.matches = true;
  listener();
  assert.deepEqual(states, [false, true, false]);
  cleanup();
  assert.equal(listener, undefined);
});

for (const endpoint of ["/api/threads"]) {
  test(`${endpoint} badge polls only while mobile and signed in`, async () => {
    const { code, dependencies } = effectContaining(endpoint);
    assert.match(dependencies, /\bisMobile\b/);
    let requests = 0;
    let interval: (() => void) | undefined;
    const listeners = new Map<string, () => void>();
    const context = {
      isMobile: false,
      isFeedPage: false,
      isSignedIn: true,
      authUser: { id: "user" },
      fetch: async () => {
        requests++;
        return { json: async () => ({ unreadCount: 0, threads: [] }) };
      },
      setUnreadCount: () => {},
      setUnreadMessageCount: () => {},
      document: { visibilityState: "visible" },
      startVisiblePolling: (callback: () => void) => {
        interval = callback;
        return () => { interval = undefined; };
      },
      window: {
        addEventListener: (name: string, callback: () => void) => listeners.set(name, callback),
        removeEventListener: (name: string) => listeners.delete(name),
      },
    };
    const effect = vm.runInNewContext(code, context) as () => (() => void) | undefined;
    assert.equal(effect(), undefined);
    assert.equal(requests, 0);
    context.isMobile = true;
    context.isSignedIn = false;
    assert.equal(effect(), undefined);
    assert.equal(requests, 0);
    context.isSignedIn = true;
    const cleanup = effect();
    assert.equal(requests, 1);
    assert.ok(interval);
    interval();
    assert.equal(requests, 2);
    assert.ok(cleanup);
    cleanup();
    assert.equal(interval, undefined);
    assert.equal(listeners.size, 0);
    context.document.visibilityState = "hidden";
    const cleanupHidden = effect();
    assert.equal(requests, 2);
    listeners.get("messages:read")?.();
    assert.equal(requests, 2);
    assert.ok(cleanupHidden);
    cleanupHidden();
    await new Promise<void>(resolve => setImmediate(resolve));
  });
}
