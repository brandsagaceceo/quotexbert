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
    const code = ts.transpileModule(readFileSync("components\\JobProgressPhotos.tsx", "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      let photos = [{ id: "p1", title: "Kitchen progress", kind: "progress_photo", occurredOn: "2026-02-28", createdAt: "2026-03-01T00:00:00Z" }];
      window.calls = [];
      window.fetch = async (url, options = {}) => {
        window.calls.push({ url, method: options.method || "GET", body: options.body });
        if (options.method === "DELETE") photos = [];
        return { ok: true, json: async () => ({ photos, role: "homeowner", nextCursor: null }) };
      };
      window.confirm = () => true;
      const require = (name) => { if (name === "react") return window.React; throw new Error(name); };
      const exports = {};
      ${code}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default, { jobId: "job1" }));
    ` });
    await page.getByText("Kitchen progress").waitFor();
    await page.getByText("Progress · 2026-02-28").waitFor();
    assert.equal(await page.getByRole("link", { name: "Download original" }).getAttribute("href"), "/api/jobs/job1/progress-photos/p1");
    await page.getByRole("button", { name: "Stop sharing" }).click();
    await page.getByText("No photos are currently shared.").waitFor();
    const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string; body: string }> }).calls);
    assert.ok(calls.some((call) => call.method === "DELETE" && call.url === "/api/jobs/job1/progress-photos" && JSON.parse(call.body).documentId === "p1"));
    console.log("Shared photo chronology and owner unsharing work at mobile width");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
