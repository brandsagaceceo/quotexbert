import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { CANADIAN_POSTAL_CODE_REGEX } from "../lib/validation/schemas";

const source = ts.createSourceFile(
  "EstimatorMain.tsx",
  readFileSync("components/EstimatorMain.tsx", "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
let handler: ts.Expression | undefined;
function findHandler(node: ts.Node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(source) === "handleSubmit") {
    handler = node.initializer;
  }
  ts.forEachChild(node, findHandler);
}
findHandler(source);
assert.ok(handler);
const code = ts.transpileModule(`(${handler.getText(source)})`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText;

test("the completed estimate receives its own photos without replacing a waiting cache", async () => {
  for (const withPhoto of [true, false]) {
    const calls: string[][] = [];
    const storage = new Map([["estimate_photos", "older-photo"]]);
    const submit = vm.runInNewContext(code, {
      isSignedIn: true, isBlocked: false, onBlocked: () => {},
      photos: withPhoto ? [{ file: {}, isExample: false }] : [],
      description: "Test renovation", projectType: "Kitchen", postalCode: "",
      userId: "owner", CANADIAN_POSTAL_CODE_REGEX, AbortController,
      setError: () => {}, setGuestMessage: () => {}, setIsLoading: () => {}, setLoadingStage: () => {},
      compressImage: async () => "data:image/jpeg;base64,new",
      onEstimateComplete: (_result: unknown, photos: string[]) => calls.push(photos),
      fetch: async () => ({ ok: true, json: async () => ({ summary: "Test" }) }),
      localStorage: {
        getItem: (key: string) => storage.get(key) || null,
        setItem: (key: string, value: string) => storage.set(key, value),
      },
      setTimeout: (callback: () => void) => { callback(); return 1; },
      clearTimeout: () => {},
      document: { getElementById: () => null },
      console,
    }) as (event: { preventDefault(): void }) => Promise<void>;
    await submit({ preventDefault() {} });
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.length, withPhoto ? 1 : 0);
    if (withPhoto) assert.equal(calls[0]?.[0], "data:image/jpeg;base64,new");
    assert.equal(storage.get("estimate_photos"), "older-photo");
  }
});
