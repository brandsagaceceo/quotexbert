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
    const component = ts.transpileModule(readFileSync("components\\contractor\\AutoPilotSettingsPanel.tsx", "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    for (const available of [false, true]) {
      for (const materialRatesAvailable of [false, true]) {
      const page = await browser.newPage();
      try {
        await page.setContent('<div id="root"></div>');
        await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
        await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
        await page.addScriptTag({ content: `
          const hours = Object.fromEntries(["monday","tuesday","wednesday","thursday","friday","saturday","sunday"].map((day) => [day, { enabled: false, start: "09:00", end: "17:00" }]));
          window.fetch = async (_url, init) => {
            if (init?.method === "PATCH") { window.savedBody = JSON.parse(init.body); return { ok: true, json: async () => ({ settings: window.savedBody }) }; }
            return { ok: true, json: async () => ({
              enabled: true, estimateApprovalsAvailable: ${available},
              materialRatesAvailable: ${materialRatesAvailable}, materialRates: [],
              settings: { enabled: false, autoReplyEnabled: false, qualificationQuestionsEnabled: false, profileAnswersEnabled: false,
                consultationOffersEnabled: false, preliminaryQuoteDraftsEnabled: false, responseTone: "professional", timeZone: "America/Toronto",
                businessHours: hours, dailyCreditLimit: null, monthlyCreditLimit: null, allowUniversalCreditFallback: false,
                hourlyRateCents: null, minimumCalloutFeeCents: null, notifyLowCreditAt25: false, notifyLowCreditAt10: false,
                notifyLowCreditAtZero: false, notifyLowCreditEmail: false }, recentActivity: [],
            }) };
          };
          const exports = {};
          const require = (name) => {
            if (name === "react") return window.React;
            if (name === "next/link") return { __esModule: true, default: (props) => React.createElement("a", props, props.children) };
            if (name === "@/lib/contractor-autopilot/policy") return { resolveAutoPilotMode: () => "off" };
            throw new Error(name);
          };
          ${component}
          ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default));
        ` });
        const toggle = page.getByLabel("Request approval for preliminary estimates");
        await toggle.waitFor();
        assert.equal(await toggle.isDisabled(), !available);
        if (available) {
          await toggle.check();
        }
        if (materialRatesAvailable) {
          await page.getByRole("button", { name: "Add material rate" }).click();
          await page.getByRole("textbox", { name: "Material" }).fill("Tile");
          await page.getByRole("textbox", { name: "Unit", exact: true }).fill("box");
          await page.getByRole("textbox", { name: "Price (CAD/unit)", exact: true }).fill("25.00");
        }
        await page.getByRole("button", { name: "Save AutoPilot settings" }).click();
        await page.waitForFunction(() => Boolean((window as unknown as { savedBody?: unknown }).savedBody));
        if (available) {
          assert.equal(await page.evaluate(() => (window as unknown as { savedBody: { preliminaryQuoteDraftsEnabled: boolean } }).savedBody.preliminaryQuoteDraftsEnabled), true);
        }
        if (materialRatesAvailable) {
          assert.deepEqual(
            await page.evaluate(() => (window as unknown as { savedBody: { materialRates: Array<{ label: string; unit: string; unitPriceCents: number }> } }).savedBody.materialRates),
            [{ label: "Tile", unit: "box", unitPriceCents: 2_500 }],
            "material prices can be saved independently of AI approval readiness",
          );
        }
      } finally { await page.close(); }
      }
    }
    console.log("AutoPilot estimate approval setting respects readiness");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
