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
    const compile = (path: string) => ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const pageCode = compile("app\\homeowner\\quotes\\page.tsx");
    const comparisonCode = compile("lib\\quote-comparison.ts");
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      window.calls = [];
      const quotes = ["A", "B", "C", "D", "Other"].map((name, index) => ({
        id: name, title: "Quote " + name, description: "Description", scope: "Scope " + name,
        laborCost: 0, materialCost: 0, totalCost: 1000 + index * 100, status: "sent", version: 1,
        sentAt: "2026-12-01T00:00:00Z", expiresAt: null, items: [],
        job: { id: name === "Other" ? "other-job" : "job", title: name === "Other" ? "Bath" : "Kitchen", category: "kitchen", zipCode: "M1M1M1", budget: 2000 },
        contractor: { name: "Contractor " + name, contractorProfile: null }, conversation: { id: "conversation-" + name }
      }));
      window.fetch = async (url) => { window.calls.push(url); return { ok: true, json: async () => quotes }; };
      const comparison = (() => { const exports = {}; ${comparisonCode} return exports; })();
      const exports = {};
      const authUser = { id: "homeowner", role: "homeowner" };
      const require = (name) => {
        if (name === "react") return window.React;
        if (name === "@/lib/hooks/useAuth") return { useAuth: () => ({ authUser, isSignedIn: true, authLoading: false }) };
        if (name === "next/link") return { __esModule: true, default: ({ children, ...props }) => React.createElement("a", props, children) };
        if (name === "next/navigation") return { useRouter: () => ({ push: () => {} }) };
        if (name === "lucide-react") return { Sparkles: () => null };
        if (name === "@/lib/currency") return { formatBudgetDisplay: (value) => String(value) };
        if (name === "@/lib/quote-comparison") return comparison;
        throw new Error("Unexpected import: " + name);
      };
      ${pageCode}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default));
    ` });
    await page.getByLabel("Compare Quote A from Contractor A").check();
    await page.getByLabel("Compare Quote B from Contractor B").check();
    const table = page.getByRole("table", { name: "Selected quotes for Kitchen" });
    await table.getByText("Scope A").waitFor();
    await table.getByText("$1,100.00").waitFor();
    assert.equal(await table.getByText("Not provided").count(), 4);
    assert.equal(await table.getByText("Not itemized").count(), 2);
    await page.getByLabel("Compare Quote Other from Contractor Other").click();
    await page.getByRole("alert").getByText("Choose quotes for the same project.").waitFor();
    await page.getByLabel("Compare Quote C from Contractor C").check();
    await page.getByLabel("Compare Quote D from Contractor D").click();
    await page.getByRole("alert").getByText("Choose up to three quotes to compare.").waitFor();
    await page.getByRole("button", { name: "Clear comparison" }).click();
    assert.equal(await page.getByRole("table").count(), 0);
    assert.equal((await page.evaluate(() => (window as unknown as { calls: string[] }).calls)).length, 1);
    console.log("Homeowner quote comparison works at mobile width without additional requests");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
