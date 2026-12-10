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
      const token = `payload.${"a".repeat(43)}`;
      await page.goto(`https://example.test/customer-appointment-confirmation#${token}`);
      await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
      await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
      const source = readFileSync(join(process.cwd(), "app", "customer-appointment-confirmation", "page.tsx"), "utf8");
      const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
      await page.addScriptTag({ content: `
        window.calls = [];
        window.fetch = async (url, options) => {
          const body = JSON.parse(options.body);
          window.calls.push({ url, body });
          return { ok: true, json: async () => body.action === "preview"
            ? ({ appointment: { startsAt: "2030-03-01T10:00:00.000Z", durationMinutes: 60, officeType: "site_visit" } })
            : ({ confirmed: true }) };
        };
        const exports = {};
        const require = (name) => {
          if (name === "react") return window.React;
          throw new Error("Unexpected import: " + name);
        };
        ${compiled}
        ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default));
      ` });
      await page.getByText("Site visit", { exact: false }).waitFor();
      assert.equal(new URL(page.url()).hash, "");
      await page.getByRole("button", { name: "Confirm appointment" }).click();
      await page.getByText("Your confirmation was recorded.", { exact: false }).waitFor();
      const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; body: { token: string; action: string } }> }).calls);
      assert.deepEqual(calls.map((call) => call.body.action), ["preview", "confirm"]);
      assert.ok(calls.every((call) => call.url === "/api/customer-appointment-confirmation" && call.body.token === token));
    } finally { await page.close(); }
    const ownerPage = await browser.newPage();
    try {
      await ownerPage.setContent('<div id="root"></div>');
      await ownerPage.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
      await ownerPage.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
      const source = readFileSync(join(process.cwd(), "components", "contractor", "CustomerAppointmentConfirmationLink.tsx"), "utf8");
      const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
      await ownerPage.addScriptTag({ content: `
        window.calls = [];
        window.fetch = async (url, options) => {
          window.calls.push({ url, method: options.method });
          return { ok: true, json: async () => ({ token: "payload.${"a".repeat(43)}" }) };
        };
        const exports = {};
        const require = (name) => {
          if (name === "react") return window.React;
          throw new Error("Unexpected import: " + name);
        };
        ${compiled}
        ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.CustomerAppointmentConfirmationLink, { appointmentId: "appointment" }));
      ` });
      await ownerPage.getByRole("button", { name: "Create customer confirmation link" }).click();
      assert.ok((await ownerPage.getByLabel("Confirmation link").inputValue()).endsWith(`#payload.${"a".repeat(43)}`));
      const calls = await ownerPage.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string }> }).calls);
      assert.deepEqual(calls, [{ url: "/api/contractor/appointments/appointment/confirmation-link", method: "POST" }]);
    } finally { await ownerPage.close(); }
    console.log("Customer appointment confirmation interface checks passed");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
