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
    const compile = (path: string) => ts.transpileModule(readFileSync(join(process.cwd(), path), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const policy = compile("lib\\contractor-finances\\receipt-text.ts");
    const component = compile("components\\contractor\\ReceiptTextSuggestions.tsx");
    for (const mode of ["unsupported", "attached", "local"] as const) {
      const supported = mode !== "unsupported";
      const page = await browser.newPage();
      try {
        await page.setContent('<div id="root"></div>');
        await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
        await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
        await page.addScriptTag({ content: `
          window.calls = [];
          window.fetch = async (url) => {
            window.calls.push(url);
            return { ok: true, blob: async () => new Blob(["receipt"], { type: "image/png" }) };
          };
          ${supported ? `window.TextDetector = class { async detect() { return [{ rawValue: "Merchant: Shop\\nSubtotal 10.00\\nHST 1.30\\nTotal 11.30" }]; } };
          window.createImageBitmap = async () => ({ close: () => { window.closedImage = true; } });` : "delete window.TextDetector;"}
          const policy = (() => { const exports = {}; ${policy} return exports; })();
          const exports = {};
          const require = (name) => {
            if (name === "react") return window.React;
            if (name === "@/lib/contractor-finances/receipt-text") return policy;
            throw new Error("Unexpected import: " + name);
          };
          ${component}
          ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.ReceiptTextSuggestions, { ${mode === "local" ? "" : 'url: "/private-receipt",'} disabled: false, onApply: (value) => { window.applied = value; } }));
        ` });
        if (mode === "local") {
          await page.getByLabel("Receipt photo for local recognition").setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: Buffer.from("local") });
        }
        await page.getByRole("button", { name: "Suggest receipt details" }).click();
        if (!supported) {
          await page.getByRole("alert").getByText("This browser does not support receipt text recognition.", { exact: false }).waitFor();
          assert.equal((await page.evaluate(() => (window as unknown as { calls: unknown[] }).calls)).length, 0);
          await page.getByText("Paste recognized receipt text").click();
          await page.getByLabel("Receipt text").fill("Merchant: Local Shop\nDate: 2026-03-01\nSubtotal 10.00\nTax 1.30\nTotal 11.30");
          await page.getByRole("button", { name: "Suggest from pasted text" }).click();
          await page.getByText("Total: 11.30").waitFor();
          await page.getByRole("button", { name: "Review suggestions in expense form" }).click();
          const result = await page.evaluate(() => {
            const state = window as unknown as { calls: string[]; applied: { merchant: string; occurredOn: string; total: string } };
            return { calls: state.calls, applied: state.applied };
          });
          assert.deepEqual(result.calls, []);
          assert.equal(result.applied.merchant, "Local Shop");
          assert.equal(result.applied.occurredOn, "2026-03-01");
          assert.equal(result.applied.total, "11.30");
        } else {
          await page.getByText("Total: 11.30").waitFor();
          await page.getByRole("button", { name: "Review suggestions in expense form" }).click();
          const result = await page.evaluate(() => {
            const state = window as unknown as { calls: string[]; closedImage: boolean; applied: { merchant: string; total: string } };
            return { calls: state.calls, closedImage: state.closedImage, applied: state.applied };
          });
          assert.deepEqual(result.calls, mode === "local" ? [] : ["/private-receipt"]);
          assert.equal(result.closedImage, true);
          assert.equal(result.applied.merchant, "Shop");
          assert.equal(result.applied.total, "11.30");
        }
      } finally { await page.close(); }
    }
    for (const approve of [false, true]) {
      const page = await browser.newPage();
      try {
        await page.route("http://receipt.test/", (route) => route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }));
        await page.goto("http://receipt.test/");
        await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
        await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
        await page.addScriptTag({ content: `
          window.calls = [];
          Object.defineProperty(window.crypto, "randomUUID", { value: () => "receipt-request" });
          window.fetch = async (url, options) => {
            if (!options || !options.body) {
              window.calls.push({ url, recovery: true });
              return { status: 200, ok: true, json: async () => ({ suggestions: { merchant: "Store", occurredOn: null, subtotal: null, tax: null, total: "11.30" }, creditsCharged: 4, remainingCredits: 96 }) };
            }
            const body = JSON.parse(options.body); window.calls.push({ url, body });
            if (!body.approvedVersion) return { status: 409, ok: false, json: async () => ({ code: "AI_APPROVAL_REQUIRED", maxCredits: 10, receiptVersion: "version" }) };
            return { status: 200, ok: true, json: async () => ({ suggestions: { merchant: "Store", occurredOn: null, subtotal: null, tax: null, total: "11.30" }, creditsCharged: 4, remainingCredits: 96 }) };
          };
          const policy = (() => { const exports = {}; ${policy} return exports; })();
          const exports = {};
          const require = (name) => {
            if (name === "react") return window.React;
            if (name === "@/lib/contractor-finances/receipt-text") return policy;
            throw new Error("Unexpected import: " + name);
          };
          ${component}
          ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.ReceiptTextSuggestions, { url: "/private-receipt", aiEnabled: true, recoveryEnabled: true, disabled: false, onApply: (value) => { window.applied = value; } }));
        ` });
        page.on("dialog", async (dialog) => {
          assert.match(dialog.message(), /private receipt.*10 AI credits/);
          if (approve) await dialog.accept(); else await dialog.dismiss();
        });
        await page.getByRole("button", { name: "Suggest with AI" }).click();
        if (approve) {
          await page.getByText("Total: 11.30").waitFor();
          assert.equal(await page.evaluate(() => (window as unknown as { applied?: unknown }).applied), undefined);
          await page.getByRole("button", { name: "Recover last AI result" }).click();
          await page.getByText("Recovered AI suggestions.", { exact: false }).waitFor();
          await page.getByRole("button", { name: "Review suggestions in expense form" }).click();
          assert.equal(await page.evaluate(() => (window as unknown as { applied: { total: string } }).applied.total), "11.30");
        } else {
          await page.getByText("AI request cancelled.", { exact: false }).waitFor();
        }
        const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ body: Record<string, unknown> }> }).calls);
        assert.equal(calls.length, approve ? 3 : 1);
        if (approve) assert.deepEqual(calls[1]?.body, { requestId: "receipt-request", approvedVersion: "version", approvedMaxCredits: 10 });
        if (approve) assert.match((calls[2] as unknown as { url: string }).url, /requestId=receipt-request/);
      } finally { await page.close(); }
    }
    console.log("Receipt text suggestion interface checks passed");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
