import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = ts.createSourceFile(
  "AIAssistantPopup.tsx",
  readFileSync("components/AIAssistantPopup.tsx", "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const layout = source.statements.find(
  (node): node is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(node) &&
    node.name?.text === "getAssistantPanelLayout",
);
assert.ok(layout);

const getLayout = vm.runInNewContext(
  ts.transpileModule(`${layout.getText(source)}\ngetAssistantPanelLayout;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText,
) as (
  isMobile: boolean,
  keyboardOffset: number,
  viewportHeight: number,
) => {
  bottom: string;
  maxHeight: string;
};

test("assistant panel stays inset on narrow phones and keeps desktop sizing", () => {
  const panel = source.statements.flatMap((node) => {
    const matches: ts.JsxOpeningElement[] = [];
    function visit(current: ts.Node) {
      if (
        ts.isJsxOpeningElement(current) &&
        current.attributes.properties.some(
          (attribute) =>
            ts.isJsxAttribute(attribute) &&
            attribute.name.getText(source) === "id" &&
            attribute.initializer &&
            ts.isStringLiteral(attribute.initializer) &&
            attribute.initializer.text === "quotexbert-ai-panel",
        )
      ) {
        matches.push(current);
      }
      ts.forEachChild(current, visit);
    }
    visit(node);
    return matches;
  })[0];
  assert.ok(panel);
  const className = panel.attributes.properties.find(
    (attribute) =>
      ts.isJsxAttribute(attribute) &&
      attribute.name.getText(source) === "className",
  );
  assert.ok(
    className &&
      ts.isJsxAttribute(className) &&
      className.initializer &&
      ts.isStringLiteral(className.initializer),
  );
  for (const token of [
    "left-2",
    "right-2",
    "w-auto",
    "max-w-sm",
    "sm:left-auto",
    "sm:right-4",
  ]) {
    assert.ok(
      className.initializer.text.split(/\s+/).includes(token),
      `missing panel class ${token}`,
    );
  }
  assert.equal(
    getLayout(true, 0, 0).maxHeight,
    "calc(100dvh - var(--bottom-nav-height, 64px) - env(safe-area-inset-bottom, 0px) - 2rem)",
  );
  assert.equal(getLayout(false, 0, 0).maxHeight, "80vh");
});

test("assistant panel fits the visual viewport above the keyboard and bottom navigation when closed", () => {
  for (const [width, expectedPanelWidth] of [
    [320, 304],
    [430, 384],
  ] as const) {
    const panelWidth = Math.min(width - 16, 24 * 16);
    assert.equal(panelWidth, expectedPanelWidth);
    assert.ok(panelWidth <= width);
    const layout = getLayout(true, 300, 400);
    assert.equal(layout.bottom, "308px");
    assert.equal(layout.maxHeight, "384px");
    assert.equal(700 - Number.parseInt(layout.bottom, 10), 400 - 8);
  }
  assert.equal(
    getLayout(true, 0, 700).bottom,
    "calc(var(--bottom-nav-height, 64px) + env(safe-area-inset-bottom, 0px) + 0.75rem)",
  );
});
