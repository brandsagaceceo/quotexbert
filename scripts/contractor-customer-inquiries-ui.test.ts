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
    const page = await browser.newPage();
    try {
      await page.route("https://example.test/**", (route) => route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }));
      const token = "a".repeat(64);
      await page.goto(`https://example.test/customer-inquiry#${token}`);
      await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
      await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
      const source = readFileSync(join(process.cwd(), "app", "customer-inquiry", "page.tsx"), "utf8");
      const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
      await page.addScriptTag({ content: `
        window.calls = [];
        window.fetch = async (url, options) => {
          window.calls.push({ url, body: JSON.parse(options.body) });
          return { ok: true, json: async () => ({ success: true }) };
        };
        const exports = {};
        const require = (name) => {
          if (name === "react") return window.React;
          if (name === "@/lib/contractor-crm/inquiries") return { INQUIRY_CONSENT_TEXT: "I agree to share these details with the contractor for this inquiry.", INQUIRY_CONSENT_VERSION: "inquiry-share-v1", INQUIRY_TIMEFRAMES: ["Not sure", "Flexible", "Within a month", "1 to 3 months", "More than 3 months"] };
          throw new Error("Unexpected import: " + name);
        };
        ${compiled}
        ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default));
      ` });
      await page.getByLabel("Name", { exact: true }).fill("Customer");
      assert.equal(new URL(page.url()).hash, "");
      await page.getByLabel("Email", { exact: true }).fill("customer@example.test");
      await page.getByLabel("Trade or service needed (optional)").fill("Plumbing");
      await page.getByLabel("Project municipality (optional)").fill("Toronto");
      await page.getByLabel("Preferred timing (optional)").selectOption("Within a month");
      await page.getByLabel("Inquiry", { exact: true }).fill("Kitchen inquiry");
      await page.getByRole("checkbox").check();
      await page.getByRole("button", { name: "Submit inquiry" }).click();
      await page.getByText("Your inquiry was submitted.", { exact: false }).waitFor();
      const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; body: { token: string; consent: boolean; consentVersion: string; trade: string; city: string; timeframe: string } }> }).calls);
      assert.equal(calls.length, 1);
      assert.equal(calls[0]?.url, "/api/customer-inquiries");
      assert.equal(calls[0]?.body.token, token);
      assert.equal(calls[0]?.body.consent, true);
      assert.equal(calls[0]?.body.consentVersion, "inquiry-share-v1");
      assert.equal(calls[0]?.body.trade, "Plumbing");
      assert.equal(calls[0]?.body.city, "Toronto");
      assert.equal(calls[0]?.body.timeframe, "Within a month");
    } finally { await page.close(); }
    const ownerPage = await browser.newPage();
    try {
      await ownerPage.setContent('<div id="root"></div>');
      await ownerPage.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
      await ownerPage.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
      const source = readFileSync(join(process.cwd(), "components", "contractor", "CustomerInquiryLinks.tsx"), "utf8");
      const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
      await ownerPage.addScriptTag({ content: `
        window.confirm = () => true;
        window.calls = [];
        window.fetch = async (url, options) => {
          window.calls.push({ url, method: options.method, contentType: options.headers["Content-Type"] });
          return { ok: true, json: async () => ({ token: "${"b".repeat(64)}", success: true }) };
        };
        const exports = {};
        const require = (name) => {
          if (name === "react") return window.React;
          throw new Error("Unexpected import: " + name);
        };
        ${compiled}
        ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.CustomerInquiryLinks));
      ` });
      await ownerPage.getByRole("button", { name: "Create inquiry link" }).click();
      assert.ok((await ownerPage.getByLabel("Inquiry link").inputValue()).endsWith(`#${"b".repeat(64)}`));
      await ownerPage.getByRole("button", { name: "Revoke unused links" }).click();
      await ownerPage.getByText("Unused inquiry links were revoked.").waitFor();
      assert.equal(await ownerPage.getByLabel("Inquiry link").count(), 0);
      const calls = await ownerPage.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string; contentType: string }> }).calls);
      assert.deepEqual(calls.map((call) => call.method), ["POST", "DELETE"]);
      assert.ok(calls.every((call) => call.url === "/api/contractor/customer-inquiry-links" && call.contentType === "application/json"));
    } finally { await ownerPage.close(); }
    console.log("Customer inquiry interface checks passed");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
