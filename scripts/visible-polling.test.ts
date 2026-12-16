import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { startVisiblePolling } from "../lib/visible-polling";

test("polling pauses while hidden, refreshes on return, and cleans up", () => {
  const originals = ["document", "setInterval", "clearInterval"].map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  const listeners = new Set<() => void>();
  const timers = new Map<number, () => void>();
  let nextId = 0;
  const document = {
    visibilityState: "visible",
    addEventListener: (_: string, callback: () => void) => listeners.add(callback),
    removeEventListener: (_: string, callback: () => void) => listeners.delete(callback),
  };
  Object.defineProperty(globalThis, "document", { configurable: true, value: document });
  Object.defineProperty(globalThis, "setInterval", {
    configurable: true,
    value: (callback: () => void) => { timers.set(++nextId, callback); return nextId; },
  });

  Object.defineProperty(globalThis, "clearInterval", {
    configurable: true,
    value: (id: number) => timers.delete(id),
  });

  try {
    let calls = 0;
    const cleanup = startVisiblePolling(() => { calls++; }, 1000);
    assert.equal(timers.size, 1);
    const firstTick = [...timers.values()][0];
    assert.ok(firstTick);
    firstTick();
    assert.equal(calls, 1);
    document.visibilityState = "hidden";
    for (const listener of listeners) listener();
    assert.equal(timers.size, 0);
    firstTick();
    assert.equal(calls, 1);
    document.visibilityState = "visible";
    for (const listener of listeners) listener();
    assert.equal(calls, 2);
    assert.equal(timers.size, 1);
    for (const listener of listeners) listener();
    assert.equal(calls, 2);
    cleanup();
    assert.equal(timers.size, 0);
    assert.equal(listeners.size, 0);

    document.visibilityState = "hidden";
    const cleanupHidden = startVisiblePolling(() => { calls++; }, 1000);
    assert.equal(timers.size, 0);
    document.visibilityState = "visible";
    for (const listener of listeners) listener();
    assert.equal(calls, 3);
    cleanupHidden();
  } finally {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test("inbox and chat wire only non-alert polling to visibility", () => {
  const cases = [
    { file: "app/messages/page.tsx", marker: "fetchThreads({ silent: true })", expected: "threads" },
    { file: "app/messages/page.tsx", marker: "fetchLatestQuotes(convId, threadId)", expected: "quotes" },
    { file: "components/Chat.tsx", marker: "startVisiblePolling(checkTyping", expected: "typing" },
  ];
  for (const item of cases) {
    const source = fs.readFileSync(item.file, "utf8");
    const ast = ts.createSourceFile(item.file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let callback: ts.Expression | undefined;
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && node.expression.getText(ast) === "useEffect" &&
          node.arguments[0]?.getText(ast).includes(item.marker)) callback = node.arguments[0];
      ts.forEachChild(node, visit);
    };
    visit(ast);
    assert.ok(callback);
    const code = ts.transpileModule(`(${callback.getText(ast)})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText;
    let poll: (() => void) | undefined;
    let stopped = false;
    const calls: string[] = [];
    const effect = vm.runInNewContext(code, {
      user: { id: "user" }, bridgeConversationId: "conversation",
      currentBridgeThreadIdRef: { current: "thread" },
      fetchThreads: () => calls.push("threads"),
      fetchLatestQuotes: (conversation: string, thread: string) => {
        assert.equal(conversation, "conversation");
        assert.equal(thread, "thread");
        calls.push("quotes");
      },
      fetchMessages: () => calls.push("messages"),
      checkTyping: () => calls.push("typing"),
      sendTyping: () => {}, typingTimeoutRef: { current: null },
      setInterval: () => 1, clearInterval: () => {}, clearTimeout: () => {},
      startVisiblePolling: (run: () => void) => {
        poll = run;
        return () => { stopped = true; };
      },
    }) as () => (() => void);
    const cleanup = effect();
    assert.ok(poll);
    poll();
    assert.deepEqual(calls, [item.expected]);
    cleanup();
    assert.equal(stopped, true);
  }
});

test("notification bell delegates polling to the visible-page scheduler", () => {
  const source = fs.readFileSync("components/NotificationBell.tsx", "utf8");
  assert.match(source, /startVisiblePolling\(fetchNotifications,\s*30000\)/);
  assert.doesNotMatch(source, /setInterval\(fetchNotifications,\s*30000\)/);
  assert.match(source, /document\.visibilityState === "visible"\)\s*fetchNotifications\(\)/);
});
