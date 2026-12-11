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
    const sharedCode = compile("components\\SharedProjectMilestones.tsx");
    const timelineCode = compile("components\\homeowner\\SavedProjectTimeline.tsx");
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      const milestone = { id: "m1", title: "Rough-in", notes: "Inspect plumbing", plannedDate: null, status: "completed", updatedAt: "2026-01-02T00:00:00.000Z" };
      let shared = false;
      let confirmed = false;
      window.calls = [];
      window.confirm = () => true;
      window.fetch = async (url, options = {}) => {
        const method = options.method || "GET";
        const body = options.body ? JSON.parse(options.body) : null;
        window.calls.push({ url, method, body });
        if (url.includes("/shared-milestones")) {
          if (method === "POST") shared = true;
          if (method === "PATCH") confirmed = true;
          if (method === "DELETE") shared = false;
          return { ok: true, json: async () => ({ role: "homeowner", canChange: true, milestones: shared ? [{ ...milestone, homeownerConfirmed: confirmed, contractorConfirmed: false }] : [], nextCursor: null }) };
        }
        return { ok: true, json: async () => ({ milestones: [milestone], nextCursor: null }) };
      };
      const sharedModule = (() => {
        const exports = {};
        const require = (name) => { if (name === "react") return window.React; throw new Error(name); };
        ${sharedCode}
        return exports;
      })();
      const exports = {};
      const require = (name) => {
        if (name === "react") return window.React;
        if (name === "@/components/SharedProjectMilestones") return sharedModule;
        throw new Error(name);
      };
      ${timelineCode}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default, { projectId: "p1", jobId: "job1" }));
    ` });
    await page.getByText("Rough-in", { exact: true }).waitFor();
    const initial = await page.evaluate(() => (window as unknown as { calls: Array<{ method: string }> }).calls);
    assert.deepEqual(initial.map((call) => call.method), ["GET"]);
    await page.getByRole("button", { name: "Share with contractor" }).click();
    await page.getByRole("button", { name: "Confirm milestone" }).click();
    await page.getByText("Homeowner: confirmed · Contractor: not confirmed").waitFor();
    const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ method: string; body: { milestoneId: string; version?: string } | null }> }).calls);
    assert.deepEqual(calls.find((call) => call.method === "POST")?.body, { milestoneId: "m1" });
    assert.deepEqual(calls.find((call) => call.method === "PATCH")?.body, { milestoneId: "m1", version: "2026-01-02T00:00:00.000Z" });
    console.log("Explicit milestone sharing and confirmation work at mobile width");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
