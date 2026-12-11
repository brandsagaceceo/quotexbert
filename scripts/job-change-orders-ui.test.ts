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
    const code = ts.transpileModule(readFileSync("components\\JobChangeOrders.tsx", "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      let orders = [{ id: "c1", title: "Existing change", scope: "Additional work", scheduleImpact: "One day", amountDeltaCents: 5000, status: "pending", requestedByRole: "contractor", createdAt: "2026-01-01T00:00:00.000Z", respondedAt: null, current: true, canRespond: true, canWithdraw: false }];
      window.calls = [];
      window.confirm = () => true;
      window.fetch = async (url, options = {}) => {
        const method = options.method || "GET"; const body = options.body ? JSON.parse(options.body) : null;
        window.calls.push({ url, method, body });
        if (method === "PATCH") orders[0] = { ...orders[0], status: "approved", canRespond: false };
        if (method === "POST") orders.push({ ...body, id: "c2", status: "pending", requestedByRole: "homeowner", createdAt: "2026-01-01T00:00:00.000Z", respondedAt: null, current: true, canRespond: false, canWithdraw: true });
        return { ok: true, json: async () => ({ orders, canCreate: true, nextCursor: null }) };
      };
      const require = (name) => { if (name === "react") return window.React; throw new Error(name); };
      const exports = {};
      ${code}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default, { jobId: "job1" }));
    ` });
    await page.getByText("Existing change").waitFor();
    await page.getByRole("button", { name: "Approve" }).click();
    await page.getByText("Requested by contractor · approved").waitFor();
    await page.getByLabel("Title").fill("Reduce tile");
    await page.getByLabel("Proposed scope").fill("Remove some tile work");
    await page.getByLabel("Change in amount, CAD (optional; use minus for a reduction)").fill("-12.34");
    await page.getByRole("button", { name: "Send change request" }).click();
    await page.getByText("Reduce tile", { exact: true }).waitFor();
    await page.getByText("Change in amount: -$12.34").waitFor();
    const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string; body: { id?: string; action?: string; amountDeltaCents?: number } | null }> }).calls);
    assert.deepEqual(calls.find((call) => call.method === "PATCH")?.body, { id: "c1", action: "approve" });
    assert.equal(calls.find((call) => call.method === "POST")?.body?.amountDeltaCents, -1234);
    assert.ok(calls.every((call) => call.url === "/api/jobs/job1/change-orders"));
    console.log("Change requests and independent review work at mobile width");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
