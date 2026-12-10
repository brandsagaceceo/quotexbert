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
    const source = readFileSync(join(process.cwd(), "app", "contractor", "jobs", "[id]", "finances", "page.tsx"), "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
    for (const enabled of [false, true]) {
      const page = await browser.newPage();
      try {
        await page.setContent('<div id="root"></div>');
        await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
        await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
        await page.addScriptTag({ content: `
          window.fetch = async () => ({ ok: ${enabled}, json: async () => (${enabled ? JSON.stringify({
            job: { title: "Kitchen" }, entries: [], totals: [
              { basis: "actual", category: "revenue", amountCents: 50000 },
              { basis: "actual", category: "materials", amountCents: 12500 },
              { basis: "estimated", category: "materials", amountCents: 20000 },
            ], hasMore: false,
            quotes: [{ id: "quote", title: "Renovation", status: "accepted", version: 1, totalCost: 1000 }], hasMoreQuotes: false,
          }) : JSON.stringify({ error: "Job finances are not enabled." })}) });
          const exports = {};
          const router = { push: () => {} };
          const require = (name) => {
            if (name === "react") return window.React;
            if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children) };
            if (name === "next/navigation") return { useParams: () => ({ id: "job-1" }), useRouter: () => router };
            if (name === "@/lib/hooks/useAuth") return { useAuth: () => ({ authUser: { id: "contractor", role: "contractor" }, isSignedIn: true, authLoading: false }) };
            if (name === "@/lib/contractor-finances/policy") return { FINANCIAL_CATEGORIES: ["revenue", "materials", "labour", "subcontractors", "other"] };
            throw new Error("Unexpected import: " + name);
          };
          ${compiled}
          ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default));
        ` });
        if (enabled) {
          await page.getByText("Recorded balance:", { exact: false }).waitFor();
          assert.match(await page.getByText("Recorded balance:", { exact: false }).innerText(), /375\.00/);
          assert.match(await page.getByText("Recorded expenses:", { exact: false }).innerText(), /125\.00/);
          assert.match(await page.getByText("Profit based on recorded amounts:", { exact: false }).innerText(), /375\.00/);
          assert.match(await page.getByRole("listitem").filter({ hasText: "Renovation · version 1" }).innerText(), /1,000\.00/);
          await page.getByLabel("Quote for this calculation").selectOption("quote");
          assert.match(await page.getByText("Estimated profit:", { exact: false }).innerText(), /800\.00/);
        } else {
          await page.getByRole("alert").getByText("Job finances are not enabled.").waitFor();
          assert.equal(await page.getByRole("button", { name: "Save entry" }).count(), 0);
        }
      } finally { await page.close(); }
    }
    console.log("Contractor financial entry UI checks passed");
  } finally { await browser.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
