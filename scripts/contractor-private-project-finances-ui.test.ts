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
    const source = readFileSync(join(process.cwd(), "components", "contractor", "ContractorFinances.tsx"), "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
    await page.addScriptTag({ content: `
      window.calls = [];
      window.hasReceipt = false;
      window.fetch = async (url, options) => {
        const method = options?.method || "GET";
        const body = typeof options?.body === "string" ? JSON.parse(options.body) : null;
        window.calls.push({ url, method, body });
        if (url.endsWith("/receipt") && method === "POST") { window.hasReceipt = true; return { ok: true, json: async () => ({ success: true }) }; }
        if (url.endsWith("/receipt") && method === "DELETE") { window.hasReceipt = false; return { ok: true, json: async () => ({ success: true }) }; }
        return { ok: true, json: async () => ({ job: { title: "Kitchen" }, entries: [
          { id: "expense-1", basis: "actual", category: "materials", amountCents: 5000, description: "Supplies",
            occurredOn: "2026-03-01", merchant: null, subtotalCents: null, taxCents: null, hasReceipt: window.hasReceipt }
        ], totals: [
          { basis: "actual", category: "revenue", amountCents: 15000 },
          { basis: "actual", category: "materials", amountCents: 5000 },
          { basis: "estimated", category: "labour", amountCents: 4000 }
        ], hasMore: false, quotes: [], hasMoreQuotes: false, receiptUploadsEnabled: true, receiptRemovalEnabled: true, quotedValueCents: 20000,
          approvedPriceAdjustmentCents: 6000, unpricedApprovedChangeOrders: 2 }) };
      };
      const exports = {};
      const router = { push: () => {} };
      const require = (name) => {
        if (name === "react") return window.React;
        if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children) };
        if (name === "next/navigation") return { useRouter: () => router };
        if (name === "@/lib/hooks/useAuth") return { useAuth: () => ({ authUser: { id: "contractor", role: "contractor" }, isSignedIn: true, authLoading: false }) };
        if (name === "@/lib/contractor-finances/policy") return { FINANCIAL_CATEGORIES: ["revenue", "materials", "labour", "subcontractors", "other"] };
        if (name === "@/components/contractor/ReceiptTextSuggestions") return { ReceiptTextSuggestions: ({ url, onApply }) => url ? null : React.createElement("button", { type: "button", onClick: () => onApply({ merchant: "Store", occurredOn: "2026-03-01", subtotal: "20.00", tax: "5.00", total: "25.00" }) }, "Apply local test suggestions") };
        if (name === "@/components/contractor/PreliminaryLaborCalculator") return { PreliminaryLaborCalculator: ({ onUse }) => React.createElement("button", { onClick: () => onUse(12500) }, "Use test labor amount") };
        throw new Error("Unexpected import: " + name);
      };
      ${compiled}
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default, { id: "project-1", isPrivateProject: true }));
    ` });
    await page.getByLabel("Quoted value (CAD)").waitFor();
    assert.equal(await page.getByLabel("Quoted value (CAD)").inputValue(), "200.00");
    assert.match(await page.getByText("Estimated profit:", { exact: false }).innerText(), /160\.00/);
    assert.match(await page.getByText("Profit based on recorded amounts:", { exact: false }).innerText(), /100\.00/);
    assert.match(await page.getByText("Customer-approved change-order price adjustments:", { exact: false }).innerText(), /60\.00/);
    assert.match(await page.getByText("Revenue received:", { exact: false }).innerText(), /150\.00/);
    await page.getByText(/approved change request\(s\) did not specify a price adjustment; this subtotal is incomplete/).waitFor();
    await page.getByText("Planned: Not entered · Recorded:", { exact: false }).waitFor();
    await page.getByText("Recorded: Not entered", { exact: false }).waitFor();
    assert.equal(await page.getByText(/(?:over|under) planned so far/).count(), 0);
    assert.equal(await page.getByText("Existing quotes").count(), 0);
    await page.getByLabel("Quoted value (CAD)").fill("250.00");
    await page.getByRole("button", { name: "Save quoted value" }).click();
    await page.getByText("Quoted value saved for planning. It is not received revenue.").waitFor();
    assert.match(await page.getByText("Estimated profit:", { exact: false }).innerText(), /210\.00/);
    await page.getByText("Suggest details before saving").click();
    await page.getByRole("button", { name: "Apply local test suggestions" }).click();
    assert.equal(await page.getByLabel("Amount (CAD)").inputValue(), "25.00");
    assert.equal(await page.getByLabel("Merchant (optional)").inputValue(), "Store");
    await page.getByLabel("Description").fill("Paint");
    await page.getByLabel("Date (incurred or planned)").fill("2026-03-01");
    await page.getByRole("button", { name: "Save entry" }).click();
    await page.getByText("Entry saved.").waitFor();
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Use test labor amount" }).click();
    assert.equal(await page.getByLabel("Quoted value (CAD)").inputValue(), "125.00");
    await page.getByText("Preliminary amount added to the form. Review and adjust it before saving.").waitFor();
    await page.getByLabel("Receipt photo").setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: Buffer.from("photo") });
    await page.getByRole("button", { name: "Attach receipt" }).click();
    const receiptLink = page.getByRole("link", { name: "View receipt" });
    await receiptLink.waitFor();
    assert.equal(await receiptLink.getAttribute("href"), "/api/contractor/projects/project-1/finances/expense-1/receipt");
    page.once("dialog", (dialog) => void dialog.dismiss());
    await page.getByRole("button", { name: "Remove receipt" }).click();
    assert.equal(await page.evaluate(() => (window as unknown as { calls: Array<{ method: string }> }).calls.filter((call) => call.method === "DELETE").length), 0);
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Remove receipt" }).click();
    await page.getByText("Receipt removed from the expense and queued for storage cleanup. Physical deletion is not immediate or guaranteed.").waitFor();
    await page.getByRole("button", { name: "Delete", exact: true }).waitFor();
    const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string; body: { amountCents?: number } | null }> }).calls);
    assert.ok(calls.some((call) => call.url === "/api/contractor/projects/project-1/finances/expense-1/receipt" && call.method === "POST"));
    assert.ok(calls.some((call) => call.url === "/api/contractor/projects/project-1/finances/expense-1/receipt" && call.method === "DELETE"));
    assert.equal(calls.find((call) => call.method === "POST" && call.url === "/api/contractor/projects/project-1/finances")?.body?.amountCents, 2500);
    console.log("Private project finance UI and recorded profit checks passed");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
