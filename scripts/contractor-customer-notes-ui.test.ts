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
    const source = readFileSync(join(process.cwd(), "components", "contractor", "CustomerNoteHistory.tsx"), "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
    await page.addScriptTag({ content: `
      window.calls = []; window.notes = []; window.showOlder = false;
      window.fetch = async (url, options) => {
        const method = options?.method || "GET"; window.calls.push({url, method});
        if (method === "POST") window.notes.push({id:"n1",body:JSON.parse(options.body).body,createdAt:"2026-03-01T12:00:00Z"});
        if (method === "DELETE") window.notes = [];
        if (method === "GET" && window.showOlder) {
          const older = url.includes("?cursor=");
          return {ok:true,json:async()=>({notes:[{id:older?"old":"recent",body:older?"Older note":"Recent note",createdAt:"2026-03-01T12:00:00Z"}],nextCursor:older?null:"recent"})};
        }
        return {ok:true,json:async()=>({notes:window.notes,nextCursor:null,success:true})};
      };
      const exports = {}; const require = (name) => {
        if (name === "react") return window.React;
        throw new Error("Unexpected import: " + name);
      };
      ${compiled}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.CustomerNoteHistory, {customerId:"customer-1"}));
    ` });
    assert.equal(await page.evaluate(() => (window as unknown as { calls: unknown[] }).calls.length), 0);
    await page.getByRole("button", { name: "Show note history" }).click();
    await page.getByText("No dated notes yet.").waitFor();
    await page.getByLabel("New private note").fill("Called about the kitchen");
    await page.getByRole("button", { name: "Add note" }).click();
    await page.getByText("Called about the kitchen").waitFor();
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Delete note" }).click();
    await page.getByText("No dated notes yet.").waitFor();
    await page.evaluate(() => { (window as unknown as { showOlder: boolean }).showOlder = true; });
    await page.getByRole("button", { name: "Hide note history" }).click();
    await page.getByRole("button", { name: "Show note history" }).click();
    await page.getByText("Recent note").waitFor();
    await page.getByRole("button", { name: "Load older notes" }).click();
    await page.getByText("Older note").waitFor();
    const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string }> }).calls);
    assert.ok(calls.some((call) => call.method === "POST" && call.url === "/api/contractor/customers/customer-1/notes"));
    assert.ok(calls.some((call) => call.method === "DELETE" && call.url === "/api/contractor/customers/customer-1/notes/n1"));
    console.log("Customer note history UI checks passed");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
