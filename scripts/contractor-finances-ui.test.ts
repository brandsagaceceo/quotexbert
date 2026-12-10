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
    const source = readFileSync(join(process.cwd(), "components", "contractor", "ContractorFinances.tsx"), "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
    for (const enabled of [false, true]) {
      const page = await browser.newPage();
      try {
        await page.setContent('<div id="root"></div>');
        await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
        await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
        await page.addScriptTag({ content: `
          window.calls = [];
          window.fetch = async (url, options) => {
            window.calls.push({ url, method: options?.method || "GET", body: typeof options?.body === "string" ? JSON.parse(options.body) : options?.body instanceof Blob ? { type: options.body.type, size: options.body.size } : null });
            if (url.endsWith("/quote")) {
              if (!${enabled}) return { status: 503, ok: false };
              return { status: 200, ok: true, json: async () => ({ quote: { id: "older-quote", title: "Older quote", status: "accepted", version: 1, totalCost: 750 } }) };
            }
            return { ok: ${enabled}, json: async () => (${enabled ? JSON.stringify({
            job: { title: "Kitchen" }, entries: [{ id: "expense", basis: "actual", category: "materials", amountCents: 12500, description: "Supplies", occurredOn: "2026-03-01T00:00:00.000Z", merchant: "Store", subtotalCents: 10000, taxCents: 2500, hasReceipt: false }, { id: "scanned", basis: "actual", category: "other", amountCents: 900, description: "Receipt expense", occurredOn: "2026-03-01T00:00:00.000Z", merchant: null, subtotalCents: null, taxCents: null, hasReceipt: true }], totals: [
              { basis: "actual", category: "revenue", amountCents: 50000 },
              { basis: "actual", category: "materials", amountCents: 12500 },
              { basis: "estimated", category: "materials", amountCents: 20000 },
            ], hasMore: false, receiptUploadsEnabled: true,
            quotes: [{ id: "quote", title: "Renovation", status: "accepted", version: 1, totalCost: 1000 }], hasMoreQuotes: false,
          }) : JSON.stringify({ error: "Job finances are not enabled." })}) };
          };
          const exports = {};
          const router = { push: () => {} };
          const require = (name) => {
            if (name === "react") return window.React;
            if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children) };
            if (name === "next/navigation") return { useParams: () => ({ id: "job-1" }), useRouter: () => router };
            if (name === "@/lib/hooks/useAuth") return { useAuth: () => ({ authUser: { id: "contractor", role: "contractor" }, isSignedIn: true, authLoading: false }) };
            if (name === "@/lib/contractor-finances/policy") return { FINANCIAL_CATEGORIES: ["revenue", "materials", "labour", "subcontractors", "other"] };
            if (name === "@/components/contractor/ReceiptTextSuggestions") return { ReceiptTextSuggestions: ({ onApply, url }) => url ? React.createElement("button", { onClick: () => onApply({ merchant: "Shop", occurredOn: null, subtotal: null, tax: "1.25", total: "11.25" }) }, "Apply test suggestions") : null };
            if (name === "@/components/contractor/PreliminaryLaborCalculator") return { PreliminaryLaborCalculator: () => null };
            throw new Error("Unexpected import: " + name);
          };
          ${compiled}
          ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default, { id: "job-1" }));
        ` });
        if (enabled) {
          await page.getByText("Recorded balance:", { exact: false }).waitFor();
          assert.match(await page.getByText("Recorded balance:", { exact: false }).innerText(), /375\.00/);
          assert.match(await page.getByText("Recorded expenses:", { exact: false }).innerText(), /125\.00/);
          assert.match(await page.getByText("Profit based on recorded amounts:", { exact: false }).innerText(), /375\.00/);
          await page.getByText("$75.00 under planned so far.").waitFor();
          assert.match(await page.getByRole("listitem").filter({ hasText: "Renovation · version 1" }).innerText(), /1,000\.00/);
          await page.getByLabel("Quote for this calculation").waitFor({ state: "visible" });
          await page.waitForFunction(() => document.querySelector("select")?.value === "older-quote");
          assert.match(await page.getByText("Estimated profit:", { exact: false }).innerText(), /550\.00/);
          await page.getByLabel("Quote for this calculation").selectOption("quote");
          assert.match(await page.getByText("Estimated profit:", { exact: false }).innerText(), /800\.00/);
          await page.getByRole("button", { name: "Save planning quote" }).click();
          await page.getByText("Planning quote saved. A quote is not received revenue.").waitFor();
          await page.getByRole("button", { name: "Edit", exact: true }).first().click();
          assert.equal(await page.getByLabel("Merchant (optional)").inputValue(), "Store");
          assert.equal(await page.getByLabel("Subtotal (optional, CAD)").inputValue(), "100.00");
          await page.getByLabel("Taxes (optional, CAD)").fill("26.25");
          await page.getByRole("button", { name: "Save entry" }).click();
          await page.getByText("Entry saved.").waitFor();
          const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ method: string; body: { taxCents?: number; subtotalCents?: number; amountCents?: number; quoteId?: string } }> }).calls);
          const patch = calls.find((call) => call.method === "PATCH");
          assert.equal(patch?.body.taxCents, 2625);
          assert.equal(patch?.body.subtotalCents, 10000);
          assert.equal(patch?.body.amountCents, 12500);
          assert.equal(calls.find((call) => call.method === "PUT")?.body.quoteId, "quote");
          await page.getByLabel("Receipt photo").setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: Buffer.from("photo") });
          await page.getByRole("button", { name: "Attach receipt" }).click();
          await page.getByText("Receipt saved privately.").waitFor();
          await page.getByRole("button", { name: "Apply test suggestions" }).click();
          assert.equal(await page.getByLabel("Merchant (optional)").inputValue(), "Shop");
          assert.equal(await page.getByLabel("Taxes (optional, CAD)").inputValue(), "1.25");
          assert.equal(await page.getByLabel("Amount (CAD)").inputValue(), "11.25");
          assert.equal(await page.getByLabel("Date (incurred or planned)").inputValue(), "2026-03-01");
          await page.getByText("Review the suggested details in the expense form before saving.").waitFor();
          assert.equal(await page.getByRole("button", { name: "Delete", exact: true }).count(), 1);
          await page.getByText("Entries with receipt photos cannot be deleted yet.").waitFor();
          page.once("dialog", (dialog) => dialog.dismiss());
          await page.getByRole("button", { name: "Delete", exact: true }).click();
          assert.equal(await page.evaluate(() => (window as unknown as { calls: Array<{ method: string }> }).calls.filter((call) => call.method === "DELETE").length), 0);
          page.once("dialog", (dialog) => dialog.accept());
          await page.getByRole("button", { name: "Delete", exact: true }).click();
          await page.getByText("Entry deleted.").waitFor();
          assert.equal(await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string }> }).calls.filter((call) => call.method === "DELETE" && call.url.endsWith("/expense")).length), 1);
        } else {
          await page.getByRole("alert").getByText("Job finances are not enabled.").waitFor();
          assert.equal(await page.getByRole("button", { name: "Save entry" }).count(), 0);
        }
      } finally { await page.close(); }
    }
    console.log("Contractor financial entry UI checks passed");
  } finally { await browser.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
