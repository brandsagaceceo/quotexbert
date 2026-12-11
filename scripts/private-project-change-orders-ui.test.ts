import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
    const changeOrders = compile("components\\JobChangeOrders.tsx");
    const customerReview = compile("components\\customer\\CustomerProjectChangeOrderReview.tsx");
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route("http://localhost/**", (route) => route.fulfill({ body: '<div id="root"></div>' }));
    await page.goto("http://localhost/");
    await page.addScriptTag({ path: require.resolve("react").replace(/index\.js$/, "umd/react.development.js") });
    await page.addScriptTag({ path: require.resolve("react-dom").replace(/index\.js$/, "umd/react-dom.development.js") });
    await page.addScriptTag({ content: `
      window.calls = [];
      window.order = null;
      window.confirm = () => true;
      window.fetch = async (url, options = {}) => {
        const method = options.method || "GET"; const body = options.body ? JSON.parse(options.body) : null;
        window.calls.push({ url, method, body });
        if (url.endsWith("/review-link") && method === "POST") {
          window.order = { ...window.order, canCreateCustomerReviewLink: false, canRevokeCustomerReviewLink: true, customerReviewLinkActive: true, customerReviewExpiresAt: "2026-03-02T12:00:00.000Z" };
          return { ok: true, json: async () => ({ token: "A".repeat(43), expiresAt: "2026-03-02T12:00:00.000Z" }) };
        }
        if (method === "POST" && url === "/api/contractor/projects/project-1/change-orders") {
          window.order = { ...body, id: "change-1", status: "pending", requestedByRole: "contractor", createdAt: "2026-03-01T12:00:00.000Z",
            respondedAt: null, current: true, canRespond: false, canWithdraw: true, canCreateCustomerReviewLink: true, canRevokeCustomerReviewLink: false };
          return { ok: true, json: async () => ({ id: "change-1" }) };
        }
        return { ok: true, json: async () => ({ orders: window.order ? [window.order] : [], canCreate: true, nextCursor: null }) };
      };
      const require = (name) => { if (name === "react") return window.React; throw new Error(name); };
      const exports = {};
      ${changeOrders}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default, { privateProjectId: "project-1" }));
    ` });
    await page.getByLabel("Title").fill("Extra tile work");
    await page.getByLabel("Proposed scope").fill("Replace the damaged tile section.");
    await page.getByLabel("Change in amount, CAD (optional; use minus for a reduction)").fill("-12.34");
    await page.getByLabel("Additional materials estimate, CAD (optional)").fill("100.00");
    await page.getByLabel("Additional labour estimate, CAD (optional)").fill("60.00");
    await page.getByLabel("Timeline adjustment in days (optional; positive adds days, negative removes days)").fill("2");
    await page.getByRole("button", { name: "Send change request" }).click();
    await page.getByText("Extra tile work", { exact: true }).waitFor();
    await page.getByText("Additional materials estimate: $100.00").waitFor();
    await page.getByText("Timeline adjustment: +2 days").waitFor();
    await page.getByRole("button", { name: "Create customer review link" }).click();
    const linkInput = page.getByLabel("Customer review link");
    await linkInput.waitFor();
    assert.match(await linkInput.inputValue(), /^http:\/\/localhost\/customer-project-change-order#A{43}$/);
    const privateCalls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }> }).calls);
    const createCall = privateCalls.find((call) => call.method === "POST" && call.url === "/api/contractor/projects/project-1/change-orders");
    assert.deepEqual(createCall?.body, {
      title: "Extra tile work", scope: "Replace the damaged tile section.", scheduleImpact: "",
      amountDeltaCents: -1234, materialsDeltaCents: 10000, labourDeltaCents: 6000, timelineDeltaDays: 2,
    });
    assert.ok(privateCalls.some((call) => call.method === "POST" && call.url === "/api/contractor/projects/project-1/change-orders/change-1/review-link"));
    await page.getByText(/must be copied and sent manually/).waitFor();

    const reviewPage = await browser.newPage();
    await reviewPage.route("http://localhost/**", (route) => route.fulfill({ body: '<div id="root"></div>' }));
    await reviewPage.goto(`http://localhost/customer-project-change-order#${"B".repeat(43)}`);
    await reviewPage.addScriptTag({ path: require.resolve("react").replace(/index\.js$/, "umd/react.development.js") });
    await reviewPage.addScriptTag({ path: require.resolve("react-dom").replace(/index\.js$/, "umd/react-dom.development.js") });
    await reviewPage.addScriptTag({ content: `
      window.calls = [];
      window.confirm = () => true;
      window.fetch = async (url, options = {}) => {
        const body = options.body ? JSON.parse(options.body) : null;
        window.calls.push({ url, body });
        if (body.action === "preview") return { ok: true, json: async () => ({ order: {
          title: "Extra tile work", scope: "Replace the damaged tile section.", scheduleImpact: "Add one day",
          amountDeltaCents: -1234, materialsDeltaCents: 10000, labourDeltaCents: 6000, timelineDeltaDays: 2,
        } }) };
        return { ok: true, json: async () => ({ success: true, decision: body.action }) };
      };
      const require = (name) => { if (name === "react") return window.React; throw new Error(name); };
      const exports = {};
      ${customerReview}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default));
    ` });
    await reviewPage.getByText("Extra tile work", { exact: true }).waitFor();
    await reviewPage.getByRole("button", { name: "Approve change request" }).click();
    await reviewPage.getByText("Your approve decision was recorded.", { exact: false }).waitFor();
    assert.equal(await reviewPage.evaluate(() => window.location.hash), "");
    const reviewCalls = await reviewPage.evaluate(() => (window as unknown as { calls: Array<{ url: string; body: { token: string; action: string } }> }).calls);
    assert.ok(reviewCalls.every((call) => call.url === "/api/customer-project-change-order"));
    assert.equal(reviewCalls.at(-1)?.body.action, "approve");
    assert.equal(reviewCalls.at(-1)?.body.token, "B".repeat(43));
    console.log("Private project change-order editor, manual review link and customer approval UI passed at mobile width");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
