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
    const source = readFileSync(join(process.cwd(), "components", "contractor", "AutoPilotServiceArea.tsx"), "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
    for (const enabled of [false, true]) {
      const page = await browser.newPage();
      try {
        await page.setContent('<div id="root"></div>');
        await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
        await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
        await page.addScriptTag({ content: `
          window.calls = [];
          window.fetch = async (url, options) => {
            const method = options?.method || "GET";
            const body = options?.body ? JSON.parse(options.body) : null;
            window.calls.push({ url, method, body });
            if (!${enabled}) return { status: 503, ok: false };
            return { status: 200, ok: true, json: async () => ({ cities: body?.cities || ["Toronto"] }) };
          };
          const exports = {};
          const require = (name) => {
            if (name === "react") return window.React;
            throw new Error("Unexpected import: " + name);
          };
          ${compiled}
          ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.AutoPilotServiceArea));
        ` });
        if (!enabled) {
          await page.waitForFunction(() => (window as unknown as { calls: unknown[] }).calls.length === 1);
          assert.equal(await page.getByLabel("Service cities").count(), 0);
        } else {
          const field = page.getByLabel("Service cities");
          await field.fill("Toronto\nMississauga");
          await page.getByRole("button", { name: "Save service cities" }).click();
          await page.getByText("Service cities saved. No message was sent.").waitFor();
          const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string; body: { cities: string[] } | null }> }).calls);
          assert.deepEqual(calls.map((call) => call.method), ["GET", "PUT"]);
          assert.deepEqual(calls[1]?.body?.cities, ["Toronto", "Mississauga"]);
          assert.ok(calls.every((call) => call.url === "/api/contractor/autopilot/service-area"));
        }
      } finally { await page.close(); }
    }
    console.log("AutoPilot service city interface checks passed");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
