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
    const code = ts.transpileModule(readFileSync("components\\homeowner\\PropertyHistory.tsx", "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      let records = [];
      window.calls = [];
      window.fetch = async (url, options = {}) => {
        const body = options.body ? JSON.parse(options.body) : null;
        window.calls.push({ url, method: options.method || "GET", body });
        if (options.method === "POST") records.push({ ...body, id: "record" });
        if (options.method === "PUT") records[0].projectId = body.projectId;
        return { ok: true, json: async () => ({ records, costBasisEnabled: true, projectLinksEnabled: true, nextCursor: null }) };
      };
      const require = (name) => { if (name === "react") return window.React; throw new Error(name); };
      const exports = {};
      ${code}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default, {
        propertyId: "p1",
        projects: [{ id: "project1", title: "Kitchen" }],
        confirmedCompletions: [{ id: "project1", title: "Kitchen renovation", completedAt: "2026-03-10T00:00:00.000Z" }],
      }));
    ` });
    await page.getByLabel("Title").fill("Roof maintenance");
    await page.getByLabel("Amount in CAD (optional)").fill("1.234");
    await page.getByRole("button", { name: "Save record" }).click();
    await page.getByRole("alert").getByText("Enter a non-negative CAD amount with at most two decimal places.").waitFor();
    await page.getByLabel("Amount in CAD (optional)").fill("100.05");
    await page.getByLabel("Record type").selectOption("maintenance");
    await page.getByLabel("Amount type").selectOption("estimated");
    await page.getByRole("button", { name: "Save record" }).click();
    await page.getByText("Homeowner-confirmed job completions").waitFor();
    await page.getByText("Kitchen renovation · 2026-03-10").waitFor();
    await page.getByText("Roof maintenance", { exact: true }).waitFor();
    await page.getByText("Estimated cost: $100.05").waitFor();
    await page.getByLabel("Project for Roof maintenance").selectOption("project1");
    await page.waitForFunction(() => (window as unknown as { calls: Array<{ method: string }> }).calls.some((call) => call.method === "PUT"));
    const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string; body: { costCents: number; kind: string; costBasis: string } | null }> }).calls);
    const post = calls.find((call) => call.method === "POST");
    assert.equal(post?.url, "/api/homeowner/properties/p1/records");
    assert.equal(post?.body?.costCents, 10005);
    assert.equal(post?.body?.kind, "maintenance");
    assert.equal(post?.body?.costBasis, "estimated");
    console.log("Property history validates and saves exact CAD amounts at mobile width");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
