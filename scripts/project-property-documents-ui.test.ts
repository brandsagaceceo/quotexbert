import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import ts from "typescript";

async function main() {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}),
  });
  try {
    const code = ts.transpileModule(readFileSync("components\\homeowner\\ProjectPropertyDocuments.tsx", "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      window.fetch = async () => ({ ok: true, json: async () => ({ properties: [
        { id: "p1", name: "Home", projects: [{ projectId: "project1" }] }
      ] }) });
      const require = (name) => {
        if (name === "react") return window.React;
        if (name === "@/components/homeowner/PropertyDocuments") return { __esModule: true, default: (props) => React.createElement("p", null, "Files: " + props.propertyId + "/" + props.onlyProjectId) };
        if (name === "@/components/homeowner/PropertyHistory") return { __esModule: true, default: (props) => React.createElement("p", null, "History: " + props.propertyId + "/" + props.onlyProjectId) };
        throw new Error(name);
      };
      const exports = {};
      ${code}
      const root = ReactDOM.createRoot(document.getElementById("root"));
      root.render(React.createElement(exports.default, { project: { id: "project1", title: "Kitchen" } }));
      window.renderUnassigned = () => root.render(React.createElement(exports.default, { project: { id: "other", title: "Other" } }));
    ` });
    await page.getByText("Property: Home").waitFor();
    await page.getByText("Files: p1/project1").waitFor();
    await page.getByRole("button", { name: "View project history" }).click();
    await page.getByText("History: p1/project1").waitFor();
    await page.evaluate(() => (window as unknown as { renderUnassigned: () => void }).renderUnassigned());
    await page.getByText("Assign this project to a property", { exact: false }).waitFor();
    assert.equal(await page.getByText("Files:", { exact: false }).count(), 0);
    console.log("Project files select an assigned property and handle unassigned projects at mobile width");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
