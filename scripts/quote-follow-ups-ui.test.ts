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
  const compile = (file: string) => ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const component = compile(join(process.cwd(), "components", "contractor", "QuoteFollowUp.tsx"));
  const queue = compile(join(process.cwd(), "components", "contractor", "QuoteFollowUpQueue.tsx"));
  try {
    for (const mode of ["disabled", "switch", "queue"] as const) {
      const page = await browser.newPage();
      try {
        await page.setContent('<div id="root"></div>');
        await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
        await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
        await page.addScriptTag({ content: `
          window.calls = [];
          window.fetch = async (url, options) => {
            const method = options?.method || "GET";
            window.calls.push({ url, method, body: options?.body ? JSON.parse(options.body) : null });
            if (${JSON.stringify(mode)} === "disabled") return { ok: false, status: 503, json: async () => ({ error: "Quote follow-ups are not enabled." }) };
            if (method !== "GET") return { ok: true, status: 200, json: async () => ({ success: true }) };
            if (${JSON.stringify(mode)} === "queue") return { ok: true, status: 200, json: async () => ({ followUps: [{ quoteId: "quote /2", dueAt: "2020-03-01T10:00:00.000Z", title: "Quote", jobTitle: "Kitchen", status: "sent" }], hasMore: false, remindersEnabled: true }) };
            if (url.includes("/one/")) return new Promise((resolve) => { window.resolveOld = () => resolve({ ok: true, status: 200, json: async () => ({ followUp: { dueAt: "2020-03-01T10:00:00.000Z", note: "old" } }) }); });
            return { ok: true, status: 200, json: async () => ({ followUp: { dueAt: "2020-03-02T10:00:00.000Z", note: "new" }, remindersEnabled: true }) };
          };
          const exports = {};
          const require = (name) => {
            if (name === "react") return window.React;
            if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children) };
            throw new Error("Unexpected import: " + name);
          };
          ${mode === "queue" ? queue : component}
          const root = ReactDOM.createRoot(document.getElementById("root"));
          window.switchQuote = () => root.render(React.createElement(exports.default, { key: "two", quoteId: "two", onDirtyChange: () => {} }));
          root.render(React.createElement(exports.default, { key: "one", quoteId: "one", onDirtyChange: () => {} }));
        ` });
        if (mode === "disabled") {
          await page.getByRole("alert").getByText("Quote follow-ups are not enabled.").waitFor();
          assert.equal(await page.getByRole("button", { name: "Save follow-up" }).count(), 0);
        } else if (mode === "switch") {
          await page.waitForFunction(() => typeof (window as unknown as { resolveOld?: () => void }).resolveOld === "function");
          await page.evaluate(() => (window as unknown as { switchQuote: () => void }).switchQuote());
          await page.getByLabel("Private note (optional)").waitFor();
          await page.getByText("When due, a scheduled check can create an in-app reminder for you", { exact: false }).waitFor();
          assert.equal(await page.getByLabel("Private note (optional)").inputValue(), "new");
          await page.evaluate(() => (window as unknown as { resolveOld: () => void }).resolveOld());
          assert.equal(await page.getByLabel("Private note (optional)").inputValue(), "new");
          await page.getByLabel("Private note (optional)").fill("Updated");
          await page.getByRole("button", { name: "Save follow-up" }).click();
          await page.getByText("Follow-up saved privately. No message or reminder was sent.").waitFor();
          const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string; body: { note?: string } | null }> }).calls);
          assert.equal(calls.find((call) => call.method === "PUT")?.url, "/api/quotes/two/follow-up");
          assert.equal(calls.find((call) => call.method === "PUT")?.body?.note, "Updated");
        } else {
          const link = page.getByRole("link", { name: "Kitchen — Quote" });
          await link.waitFor();
          await page.getByText("A scheduled check can create in-app reminders when due.", { exact: false }).waitFor();
          assert.equal(await link.getAttribute("href"), "/contractor/quotes?quoteId=quote%20%2F2");
        }
      } finally { await page.close(); }
    }
    console.log("Quote follow-up interface and queue checks passed");
  } finally { await browser.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
