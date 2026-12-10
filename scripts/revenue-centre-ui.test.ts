import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const source = ts.createSourceFile(
  "page.tsx",
  readFileSync("app/admin/revenue/page.tsx", "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const page = source.statements.find(
  (node): node is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(node) && node.name?.text === "RevenueCentrePage",
);
const links = source.statements.find(
  (node): node is ts.VariableStatement =>
    ts.isVariableStatement(node) && node.declarationList.declarations.some(
      (declaration) => declaration.name.getText(source) === "links",
    ),
);
assert.ok(page && links);
const code = ts.transpileModule(
  `${links.getText(source)}\n${page.getText(source).replace("export default ", "")}\nRevenueCentrePage;`,
  { compilerOptions: { target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } },
).outputText;

function render(data: unknown, error: string, assumedRevenue = "", percentage = "") {
  const states = [data, error, false, assumedRevenue, percentage];
  let stateIndex = 0;
  const Component = vm.runInNewContext(code, {
    React,
    useState: () => [states[stateIndex++], () => {}],
    useEffect: () => {},
    Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) =>
      React.createElement("a", { ...props, href }, children),
    CreditAdjustments: ({ enabled }: { enabled: boolean }) =>
      React.createElement("p", null, enabled ? "Adjustment gate enabled" : "Adjustment gate disabled"),
    Subscribers: () => React.createElement("p", null, "Subscriber workspace"),
    PlanDraft: () => React.createElement("p", null, "Unsaved draft"),
  }) as React.ComponentType;
  return renderToStaticMarkup(React.createElement(Component));
}

test("revenue centre labels assumptions and unreconciled records separately", () => {
  const html = render({
    flags: [{ label: "Administrative adjustments", enabled: false }],
    plans: [{ id: "p", name: "Proposed Plan", categoryGroupIds: ["trade"], monthlyLeadCredits: 1, monthlyAiCredits: 2 }],
    categories: [{ id: "trade", name: "Trade", categories: [{ id: "one", name: "One" }] }],
    invoiceRecords: [{ id: "row", amount: 10, stripeInvoiceId: "invoice-1", createdAt: "2026-01-01" }],
    invoiceError: null,
    leadPurchaseRecords: null,
    leadPurchaseError: "Universal-credit records are not enabled in this environment.",
  }, "", "200", "5");
  assert.match(html, /not reconciled collected revenue/);
  assert.match(html, /currency unverified/);
  assert.match(html, /not a payment amount or revenue total/);
  assert.match(html, /Illustrative allocation/);
  assert.match(html, /10\.00/);
  assert.match(html, /Values are not saved/);
  assert.match(html, /Adjustment gate disabled/);
  assert.match(html, /href="\/admin\/lead-credit-refunds"/);
});

test("failed authorization does not render private sections or record values", () => {
  const html = render(null, "Admin access required.");
  assert.match(html, /Admin access required/);
  assert.doesNotMatch(html, /Recent subscription invoice entries|Credit balances and adjustments/);
});
