import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const source = ts.createSourceFile(
  "EstimateResults.tsx",
  readFileSync("components/EstimateResults.tsx", "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const component = source.statements.find(
  (node): node is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(node) && node.name?.text === "EstimateResults",
);
assert.ok(component);
const code = ts.transpileModule(
  `${component.getText(source).replace("export ", "")}\nEstimateResults;`,
  { compilerOptions: { target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } },
).outputText;
const icon = () => null;
const EstimateResults = vm.runInNewContext(code, {
  React,
  useState: React.useState,
  CheckCircleIcon: icon,
  ExclamationTriangleIcon: icon,
  ClipboardDocumentIcon: icon,
  ShareIcon: icon,
  BookmarkIcon: icon,
  ArrowDownTrayIcon: icon,
}) as React.ComponentType<{
  data: {
    summary: string;
    scope: string[];
    assumptions: string[];
    line_items: never[];
    totals: Record<string, number>;
    timeline: { duration_days_low: number; duration_days_high: number };
    confidence: number;
    questions_to_confirm: string[];
    next_steps: string[];
  };
}>;

test("estimate results show the supplied estimate without invented quote counts", () => {
  const html = renderToStaticMarkup(React.createElement(EstimateResults, {
    data: {
      summary: "Fixture kitchen",
      scope: ["Replace countertops"],
      assumptions: [],
      line_items: [],
      totals: {
        materials: 100,
        labor: 100,
        permit_or_fees: 0,
        overhead_profit: 0,
        subtotal: 200,
        tax_estimate: 26,
        total_low: 200,
        total_high: 300,
      },
      timeline: { duration_days_low: 1, duration_days_high: 2 },
      confidence: 0.8,
      questions_to_confirm: [],
      next_steps: ["Confirm measurements"],
    },
  }));
  assert.match(html, /Fixture kitchen/);
  assert.match(html, /Estimated Total Cost/);
  assert.match(html, /Get 3 Contractor Bids/);
  assert.match(html, /Save Estimate/);
  assert.doesNotMatch(html, /similar GTA projects|real contractor quotes/i);
  assert.doesNotMatch(source.text, /Math\.random\(\)|similar projects in the GTA/);
});
