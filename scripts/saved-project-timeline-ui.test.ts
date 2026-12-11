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
    const code = ts.transpileModule(readFileSync("components\\homeowner\\SavedProjectTimeline.tsx", "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      let milestones = [];
      window.calls = [];
      window.fetch = async (url, options = {}) => {
        window.calls.push({ url, method: options.method || "GET" });
        if (options.method === "POST") milestones.push({ ...JSON.parse(options.body), id: "m1" });
        if (options.method === "PATCH") milestones = milestones.map((item) => item.id === "m1" ? { ...item, ...JSON.parse(options.body) } : item);
        if (options.method === "DELETE") milestones = [];
        return { ok: true, json: async () => ({ milestones, nextCursor: null }) };
      };
      window.confirm = () => true;
      const require = (name) => {
        if (name === "react") return window.React;
        if (name === "@/components/SharedProjectMilestones") return { __esModule: true, default: () => null };
        throw new Error(name);
      };
      const exports = {};
      ${code}
      const root = ReactDOM.createRoot(document.getElementById("root"));
      root.render(React.createElement(exports.default, { projectId: "project" }));
      window.renderContractorTimeline = () => root.render(React.createElement(exports.default, { key: "contractor", projectId: "private-project", jobId: "job", contractorPrivate: true }));
    ` });
    await page.getByLabel("Title").fill("Plumbing");
    await page.getByLabel("Planned date (optional)").fill("2027-02-28");
    await page.getByRole("button", { name: "Save milestone" }).click();
    await page.getByText("Plumbing", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Your progress").selectOption("completed");
    await page.getByRole("button", { name: "Save milestone" }).click();
    await page.getByText("2027-02-28 · completed").waitFor();
    await page.getByText("1 of 1 milestones marked complete by you.").waitFor();
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByText("Plumbing", { exact: true }).waitFor({ state: "detached" });
    const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string }> }).calls);
    assert.ok(calls.every((call) => call.url === "/api/saved-projects/project/milestones"));
    assert.deepEqual(calls.map((call) => call.method), ["GET", "POST", "GET", "PATCH", "GET", "DELETE", "GET"]);
    await page.evaluate(() => (window as unknown as { renderContractorTimeline: () => void }).renderContractorTimeline());
    await page.getByText("These entries are private to your contractor account", { exact: false }).waitFor();
    await page.getByLabel("Title").fill("Inspection");
    await page.getByRole("button", { name: "Save milestone" }).click();
    await page.getByText("Inspection", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Share with contractor" }).count(), 0);
    const contractorCalls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string }> }).calls.slice(7));
    assert.deepEqual(contractorCalls.map((call) => call.method), ["GET", "POST", "GET"]);
    assert.ok(contractorCalls.every((call) => call.url === "/api/saved-projects/private-project/milestones?scope=contractor"));
    console.log("Private timeline create, edit and delete works at mobile width");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
