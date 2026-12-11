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
    const code = ts.transpileModule(readFileSync("components\\homeowner\\JobProjectTimeline.tsx", "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      window.calls = [];
      window.confirm = () => true;
      window.fetch = async (url, options = {}) => {
        window.calls.push({ url, method: options.method || "GET" });
        return { ok: true, json: async () => ({ projectId: options.method === "POST" ? "project" : null }) };
      };
      const require = (name) => {
        if (name === "react") return window.React;
        if (name === "@/components/homeowner/SavedProjectTimeline") return { __esModule: true, default: (props) => React.createElement("p", null, "Timeline " + props.projectId + "/" + props.jobId) };
        throw new Error(name);
      };
      const exports = {};
      ${code}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default, { jobId: "job1" }));
    ` });
    await page.getByText("This job does not have a saved project.", { exact: false }).waitFor();
    await page.getByRole("button", { name: "Create project timeline" }).click();
    await page.getByText("Timeline project/job1").waitFor();
    const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string }> }).calls);
    assert.deepEqual(calls.map((call) => call.method), ["GET", "POST"]);
    assert.ok(calls.every((call) => call.url === "/api/jobs/job1/project-timeline"));
    console.log("Explicit job timeline creation works at mobile width");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
