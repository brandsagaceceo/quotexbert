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
    const page = await browser.newPage();
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    const component = ts.transpileModule(readFileSync("app\\admin\\revenue\\AiEconomicsScenario.tsx", "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    await page.addScriptTag({ content: `
      window.fetch = async (url) => {
        window.requestedUrl = url;
        return { ok: true, json: async () => ({ payAsYouGoScenarios: [
          { packageCredits: 100, status: "illustrative", providerCostCadCents: 125, minimumPriceCadCents: 195 },
          { packageCredits: 500, status: "illustrative", providerCostCadCents: 625, minimumPriceCadCents: 1000 },
        ] }) };
      };
      const exports = {};
      const require = (name) => { if (name === "react") return window.React; throw new Error(name); };
      ${component}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default));
    ` });
    await page.getByLabel("Credit package sizes (comma-separated, up to 8)").fill("100, 500");
    await page.getByLabel("CAD per USD (verified exchange assumption)").fill("1.25");
    await page.getByLabel("Target contribution margin (%)").fill("20");
    await page.getByLabel("Processing fee (%)").fill("3");
    await page.getByLabel("Fixed processing fee (CAD)").fill("0.25");
    await page.getByLabel("Other package costs (CAD)").fill("0");
    await page.getByRole("button", { name: "Calculate illustration" }).click();
    await page.getByText("not approved prices", { exact: false }).waitFor();
    const url = await page.evaluate(() => (window as unknown as { requestedUrl: string }).requestedUrl);
    const params = new URL(url, "http://localhost").searchParams;
    assert.equal(params.get("usdToCadMicros"), "1250000");
    assert.equal(params.get("targetMarginBps"), "2000");
    assert.equal(params.get("processorFixedCents"), "25");
    assert.deepEqual(params.getAll("packageCredits"), ["100", "500"]);
    assert.equal(await page.getByRole("row").count(), 3);
    await page.getByLabel("Usage sample").selectOption("90d");
    assert.equal(await page.getByText("not approved prices", { exact: false }).count(), 0);
    console.log("AI cost scenario UI uses explicit assumptions without saving prices");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
