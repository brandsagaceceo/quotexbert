import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

test("retired quote generator always rejects requests without accessing accounts or providers", async () => {
  const source = ts.createSourceFile(
    "route.ts",
    readFileSync("app/api/quotes/generate/route.ts", "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const post = source.statements.find(
    (node): node is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(node) && node.name?.text === "POST",
  );
  assert.ok(post);
  const code = ts.transpileModule(`(${post.getText(source).replace(/^export\s+/, "")})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const handler = vm.runInNewContext(code, {
    NextResponse: {
      json: (body: unknown, options: { status: number }) => ({ body, status: options.status }),
    },
  }) as () => Promise<{ status: number; body: { error: string } }>;

  const response = await handler();
  assert.equal(response.status, 410);
  assert.match(response.body.error, /unavailable/i);
});
