import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const source = ts.createSourceFile("page.tsx", readFileSync("app/admin/lead-pricing/page.tsx", "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const page = source.statements.find((node): node is ts.FunctionDeclaration =>
  ts.isFunctionDeclaration(node) && node.name?.text === "AdminLeadPricingPage");
assert.ok(page);
const code = ts.transpileModule(`${page.getText(source).replace("export default ", "")}\nAdminLeadPricingPage;`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
}).outputText;

test("existing pricing is visible while every write action is disabled", () => {
  const states: unknown[] = [[{ id: "1", trade: "plumbing", city: "default", priceCents: 500, updatedAt: "2026-01-01" }], false, null, false, null, { trade: "", city: "default", priceCents: 900 }];
  let index = 0;
  const Component = vm.runInNewContext(code, {
    React, useState: () => [states[index++], () => {}], useEffect: () => {},
  }) as React.ComponentType;
  const html = renderToStaticMarkup(React.createElement(Component));
  assert.match(html, /Pricing changes are disabled pending approval and durable audit controls/);
  assert.match(html, /plumbing/);
  assert.equal((html.match(/disabled=""/g) || []).length, 3);
  assert.doesNotMatch(html, /Common Trade Pricing/);
});
