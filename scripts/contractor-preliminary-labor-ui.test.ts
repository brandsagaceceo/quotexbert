import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import ts from "typescript";

async function main() {
  const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    const compile = (path: string) => ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const policy = compile(join(process.cwd(), "lib", "contractor-autopilot", "policy.ts"));
    const component = compile(join(process.cwd(), "components", "contractor", "PreliminaryLaborCalculator.tsx"));
    await page.addScriptTag({ content: `
      window.calls = []; window.used = null; window.available = false;
      window.fetch = async (url, options) => {
        window.calls.push({ url, method: options?.method || "GET" });
        return window.available
          ? { ok: true, json: async () => ({ settings: { hourlyRateCents: 12000, minimumCalloutFeeCents: 25000 } }) }
          : { ok: false, json: async () => ({ error: "Rates unavailable." }) };
      };
      const policy = (() => { const exports = {}; ${policy}; return exports; })();
      const exports = {};
      const require = (name) => {
        if (name === "react") return window.React;
        if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children) };
        if (name === "@/lib/contractor-autopilot/policy") return policy;
        throw new Error("Unexpected import: " + name);
      };
      ${component}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.PreliminaryLaborCalculator, { disabled: false, onUse: (value) => { window.used = value; } }));
    ` });
    await page.getByRole("button", { name: "Prepare labor estimate from my rates" }).click();
    await page.getByRole("alert").getByText("Rates unavailable.", { exact: false }).waitFor();
    await page.getByLabel("Hourly rate (CAD)").fill("100.00");
    await page.getByLabel("Minimum callout (optional, CAD)").fill("250.00");
    await page.getByLabel("Estimated labor hours").fill("1");
    assert.match(await page.getByText("Labor-only preliminary amount:", { exact: false }).innerText(), /250\.00/);
    await page.getByRole("button", { name: "Use labor amount for planning" }).click();
    assert.equal(await page.evaluate(() => (window as unknown as { used: number }).used), 25000);
    await page.getByRole("button", { name: "Close labor estimate" }).click();
    await page.evaluate(() => { (window as unknown as { available: boolean }).available = true; });
    await page.getByRole("button", { name: "Prepare labor estimate from my rates" }).click();
    await page.getByLabel("Estimated labor hours").fill("1.5");
    assert.match(await page.getByText("Labor-only preliminary amount:", { exact: false }).innerText(), /250\.00/);
    await page.getByLabel("Estimated labor hours").fill("3");
    assert.match(await page.getByText("Labor-only preliminary amount:", { exact: false }).innerText(), /360\.00/);
    await page.getByRole("button", { name: "Use labor amount for planning" }).click();
    assert.equal(await page.evaluate(() => (window as unknown as { used: number }).used), 36000);
    await page.getByLabel("Materials charge (CAD)").fill("100.25");
    await page.getByLabel("Subcontractor charge (CAD)").fill("20.50");
    await page.getByLabel("Other charge (CAD)").fill("3.01");
    assert.match(await page.getByText("Preliminary subtotal:", { exact: false }).innerText(), /483\.76/);
    await page.getByRole("button", { name: "Use subtotal for planning" }).click();
    assert.equal(await page.evaluate(() => (window as unknown as { used: number }).used), 48376);
    await page.getByLabel("Other charge (CAD)").fill("1.234");
    assert.equal(await page.getByRole("button", { name: "Use subtotal for planning" }).count(), 0);
    await page.getByLabel("Other charge (CAD)").fill("99999999");
    assert.equal(await page.getByRole("button", { name: "Use subtotal for planning" }).count(), 0);
    const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string }> }).calls);
    assert.ok(calls.every((call) => call.url === "/api/contractor/autopilot" && call.method === "GET"));
    console.log("Preliminary labor calculator uses saved rates without AI or automatic saving");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
