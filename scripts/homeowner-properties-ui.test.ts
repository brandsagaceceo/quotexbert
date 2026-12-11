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
    const code = ts.transpileModule(readFileSync("components\\homeowner\\PropertyOrganizer.tsx", "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      let properties = [];
      window.calls = [];
      window.exportAllowed = false;
      window.downloaded = false;
      URL.createObjectURL = (blob) => { window.exportType = blob.type; return "blob:test"; };
      URL.revokeObjectURL = () => {};
      HTMLAnchorElement.prototype.click = function() { if (this.download === "quotexbert-property-summary.json") window.downloaded = true; };
      window.fetch = async (url, options = {}) => {
        window.calls.push({ url, method: options.method || "GET" });
        if (url.endsWith("/export")) {
          if (!window.exportAllowed) return { ok: false, json: async () => ({ error: "Property export is not enabled." }) };
          return { ok: true, blob: async () => new Blob(['{}'], { type: "application/json" }) };
        }
        const body = options.body ? JSON.parse(options.body) : {};
        if (options.method === "POST") properties.push({ ...body, id: "p1", projects: [] });
        if (options.method === "PATCH" && body.action === "assign") properties[0].projects = body.propertyId ? [{ projectId: body.projectId }] : [];
        if (options.method === "DELETE") properties = [];
        return { ok: true, json: async () => ({ properties }) };
      };
      window.confirm = () => true;
      const require = (name) => {
        if (name === "react") return window.React;
        if (name === "@/components/homeowner/PropertyHistory") return { __esModule: true, default: () => null };
        if (name === "@/components/homeowner/PropertyDocuments") return { __esModule: true, default: () => null };
        throw new Error(name);
      };
      const exports = {};
      ${code}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default, { projects: [{ id: "job1", title: "Kitchen" }] }));
    ` });
    await page.getByLabel("Property name").fill("Home");
    await page.getByRole("button", { name: "Save property" }).click();
    await page.getByRole("option", { name: "Home" }).waitFor({ state: "attached" });
    await page.getByLabel("Property for Kitchen").selectOption("p1");
    await page.getByText("Projects: Kitchen").waitFor();
    await page.getByRole("button", { name: "Export summary (JSON)" }).click();
    await page.getByRole("alert").getByText("Property export is not enabled.").waitFor();
    await page.evaluate(() => { (window as unknown as { exportAllowed: boolean }).exportAllowed = true; });
    await page.getByRole("button", { name: "Export summary (JSON)" }).click();
    await page.waitForFunction(() => (window as unknown as { downloaded: boolean }).downloaded);
    assert.equal(await page.evaluate(() => (window as unknown as { exportType: string }).exportType), "application/json");
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("option", { name: "Home" }).waitFor({ state: "detached" });
    const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string }> }).calls);
    assert.ok(calls.every((call) => call.url === "/api/homeowner/properties" || call.url === "/api/homeowner/properties/p1/export"));
    assert.deepEqual(calls.map((call) => call.method), ["GET", "POST", "GET", "PATCH", "GET", "GET", "GET", "DELETE", "GET"]);
    console.log("Private property creation, project linking and removal work at mobile width");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
