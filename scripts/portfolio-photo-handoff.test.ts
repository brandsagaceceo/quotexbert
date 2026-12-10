import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = ts.createSourceFile(
  "portfolio.tsx",
  readFileSync("app/profile/portfolio/page.tsx", "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const component = source.statements.find(
  (node): node is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(node) &&
    node.name?.text === "PortfolioManagementPage",
);
assert.ok(component?.body);
const handler = component.body.statements.find(
  (node): node is ts.VariableStatement =>
    ts.isVariableStatement(node) &&
    node.declarationList.declarations.some(
      (declaration) => declaration.name.getText(source) === "handleSubmit",
    ),
);
assert.ok(handler);
const code = ts.transpileModule(`${handler.getText(source)}\nhandleSubmit;`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText;

test("portfolio creates an item with the selected uploaded photo", async () => {
  const file = new File(["photo"], "room.jpg", { type: "image/jpeg" });
  const calls: { url: string; options: RequestInit }[] = [];
  let items: unknown[] = [];
  let error: string | null = null;
  const handleSubmit = vm.runInNewContext(code, {
    formData: { file, title: "Kitchen", caption: "New cabinets" },
    FormData,
    optimizeBrowserPhoto: async (selected: File) => {
      assert.equal(selected, file);
      return file;
    },
    fetch: async (url: string, options: RequestInit) => {
      calls.push({ url, options });
      if (url === "/api/upload")
        return {
          ok: true,
          json: async () => ({ files: ["https://example.test/actual.webp"] }),
        };
      return {
        ok: true,
        json: async () => ({
          id: "item",
          afterImages: ["https://example.test/actual.webp"],
        }),
      };
    },
    setUploading: () => {},
    setError: (value: string | null) => {
      error = value;
    },
    setPortfolioItems: (update: (previous: unknown[]) => unknown[]) => {
      items = update([]);
    },
    setFormData: () => {},
    setShowForm: () => {},
    document: { getElementById: () => null },
  }) as (event: { preventDefault: () => void }) => Promise<void>;
  await handleSubmit({ preventDefault: () => {} });
  assert.equal(error, null);
  assert.equal(calls.length, 2);
  assert.deepEqual(JSON.parse(calls[1]!.options.body as string).afterImages, [
    "https://example.test/actual.webp",
  ]);
  assert.equal((items[0] as { id: string }).id, "item");
});

test("a failed photo upload does not create a portfolio item", async () => {
  let requests = 0;
  let error: string | null = null;
  const handleSubmit = vm.runInNewContext(code, {
    formData: {
      file: new File(["photo"], "room.jpg", { type: "image/jpeg" }),
      title: "Kitchen",
      caption: "",
    },
    FormData,
    optimizeBrowserPhoto: async (file: File) => file,
    fetch: async () => {
      requests++;
      return { ok: false, json: async () => ({ error: "Upload failed" }) };
    },
    setUploading: () => {},
    setError: (value: string | null) => {
      error = value;
    },
    Error,
  }) as (event: { preventDefault: () => void }) => Promise<void>;
  await handleSubmit({ preventDefault: () => {} });
  assert.equal(requests, 1);
  assert.equal(error, "Upload failed");
});
