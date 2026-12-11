import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import ts from "typescript";

async function main() {
  const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    const source = readFileSync(join(process.cwd(), "components", "contractor", "PrivateCustomerProjects.tsx"), "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
    await page.addScriptTag({ content: `
      window.calls = [];
      window.items = [];
      window.fetch = async (url, options) => {
        const method = options?.method || "GET";
        const body = options?.body ? JSON.parse(options.body) : null;
        window.calls.push({ url, method, body });
        if (method === "POST") window.items.push({ id: "p1", ...body });
        if (method === "PATCH") window.items[0] = { id: body.projectId, ...body };
        return { ok: true, json: async () => ({ projects: window.items, hasMore: false }) };
      };
      const exports = {};
      const require = (name) => {
        if (name === "react") return window.React;
        if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children) };
        if (name === "@/components/homeowner/SavedProjectTimeline") return { default: (props) => React.createElement("p", null, "Timeline " + props.projectId + " private: " + props.contractorPrivate) };
        throw new Error("Unexpected import: " + name);
      };
      ${compiled}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.PrivateCustomerProjects, { customerId: "customer-1", financesEnabled: true }));
    ` });
    await page.getByRole("button", { name: "Manage private projects" }).click();
    await page.getByLabel("Project title").fill("Kitchen");
    await page.getByLabel("Trade or category").fill("Renovation");
    await page.getByLabel("Project description").fill("Replace cabinets");
    await page.getByRole("button", { name: "Save project" }).click();
    await page.getByText("Project saved privately.").waitFor();
    await page.getByText("Kitchen (active)").waitFor();
    assert.equal(await page.getByRole("link", { name: "Project finances" }).getAttribute("href"), "/contractor/projects/p1/finances");
    await page.getByRole("button", { name: "Private timeline" }).click();
    await page.getByText("Timeline p1 private: true").waitFor();
    await page.getByRole("button", { name: "Edit project" }).click();
    await page.getByLabel("Project status").selectOption("archived");
    await page.getByRole("button", { name: "Save project" }).click();
    await page.getByText("Kitchen (archived)").waitFor();
    const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string; body: { projectId?: string; status?: string } }> }).calls);
    assert.equal(calls.find((call) => call.method === "POST")?.body.status, "draft");
    assert.equal(calls.find((call) => call.method === "PATCH")?.body.projectId, "p1");
    assert.equal(calls.find((call) => call.method === "PATCH")?.body.status, "archived");
    assert.ok(calls.every((call) => call.url === "/api/contractor/customers/customer-1/projects"));
    console.log("Private project creation and archive UI checks passed");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
