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
    const code = ts.transpileModule(readFileSync("components\\homeowner\\SavedProjectJobOverview.tsx", "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      window.fetch = async () => ({ ok: true, json: async () => [
        { id: "q1", title: "Kitchen quote", totalCost: 1500, status: "sent", job: { id: "job1" }, contractor: { name: "Alex", contractorProfile: null } },
        { id: "q2", title: "Other quote", totalCost: 2500, status: "sent", job: { id: "job2" }, contractor: { name: "Sam", contractorProfile: null } }
      ] });
      const primitive = { nullable() { return this; } };
      const z = { string: () => primitive, number: () => primitive, object: () => primitive, array: () => ({ safeParse: (data) => ({ success: true, data }) }) };
      const require = (name) => {
        if (name === "react") return window.React;
        if (name === "next/link") return { __esModule: true, default: ({ children, ...props }) => React.createElement("a", props, children) };
        if (name === "@/components/JobAppointments") return { JobAppointments: ({ jobId }) => React.createElement("p", null, "Appointments for " + jobId) };
        if (name === "@/components/JobChangeOrders") return { __esModule: true, default: () => null };
        if (name === "zod") return { z };
        throw new Error(name);
      };
      const exports = {};
      ${code}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default, { jobId: "job1", jobStatus: "pending_completion" }));
    ` });
    const quote = page.getByRole("link", { name: "Kitchen quote" });
    await quote.waitFor();
    assert.equal(await quote.getAttribute("href"), "/homeowner/quotes?quoteId=q1");
    assert.equal(await page.getByText("Other quote").count(), 0);
    await page.getByText("Appointments for job1").waitFor();
    assert.equal(await page.getByRole("link", { name: "Open job messages" }).getAttribute("href"), "/messages?leadId=job1");
    assert.equal(await page.getByRole("link", { name: "Review and confirm the work" }).getAttribute("href"), "/homeowner/jobs/job1");
    console.log("Posted project shows only its quotes and links its existing appointment and message workflows");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
