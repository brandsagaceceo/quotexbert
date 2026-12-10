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
    const source = readFileSync(join(process.cwd(), "app", "contractor", "customers", "page.tsx"), "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
    for (const enabled of [false, true]) {
      const page = await browser.newPage();
      try {
        await page.setContent('<div id="root"></div>');
        await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
        await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
        await page.addScriptTag({ content: `
          window.fetch = async (url) => ({ ok: ${enabled}, json: async () => (${enabled ? `url.includes("cursor=") ? ${JSON.stringify({
            customers: [{ id: "older-record", name: "Older record", email: null, phone: null, notes: "", source: "manual", status: "new", nextFollowUpAt: null, projects: [] }],
            hasMoreCustomers: false, nextCustomerCursor: null, followUps: [],
          })} : ${JSON.stringify({
            customers: Array.from({ length: 100 }, (_, i) => ({ id: `c${i}`, name: `Contact ${i}`, email: null, phone: null, notes: "", source: i === 0 ? "external" : "manual", status: "new", nextFollowUpAt: null, projects: [], ...(i === 0 ? { inquiryConsentAt: "2026-03-01T12:00:00.000Z", inquiryConsentVersion: "inquiry-share-v1" } : {}) })),
            hasMoreCustomers: true, nextCustomerCursor: "c99", projectHistoryLimited: false, customerRemindersEnabled: true,
            followUps: [{ id: "old", name: "Older customer", email: "customer@example.test", phone: "", notes: "Private", source: "manual", status: "active", nextFollowUpAt: "2020-01-01T12:00:00.000Z" }], hasMoreFollowUps: false,
          })}` : JSON.stringify({ error: "Private customer records are not enabled." })}) });
          const exports = {};
          const router = { push: () => {} };
          const require = (name) => {
            if (name === "react") return window.React;
            if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children) };
            if (name === "next/navigation") return { useRouter: () => router };
            if (name === "@/lib/hooks/useAuth") return { useAuth: () => ({ authUser: { id: "contractor", role: "contractor" }, isSignedIn: true, authLoading: false }) };
            if (name === "@/components/contractor/CustomerInquiryLinks") return { CustomerInquiryLinks: () => null };
            if (name === "@/components/contractor/PrivateCustomerProjects") return { PrivateCustomerProjects: () => null };
            if (name === "@/components/contractor/CustomerNoteHistory") return { CustomerNoteHistory: () => null };
            if (name === "@/lib/contractor-crm/policy") return { CUSTOMER_SOURCES: ["manual", "external", "quotexbert"], CUSTOMER_STATUSES: ["new", "active", "completed", "inactive"] };
            if (name === "@/lib/contractor-crm/inquiries") return { INQUIRY_CONSENT_VERSION: "inquiry-share-v1", INQUIRY_CONSENT_TEXT: "I agree to share these details with the contractor for this inquiry." };
            throw new Error("Unexpected import: " + name);
          };
          ${compiled}
          ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default));
        ` });
        if (enabled) {
          await page.getByText("Older customer", { exact: false }).waitFor();
          await page.getByText("I agree to share these details with the contractor for this inquiry.").waitFor();
          await page.getByText("This is not verified identity or marketing consent.").waitFor();
          await page.getByText("In-app reminders are configured", { exact: false }).waitFor();
          await page.getByRole("listitem").filter({ hasText: "Older customer" }).getByRole("button", { name: "Edit" }).click();
          assert.equal(await page.getByLabel("Customer name").inputValue(), "Older customer");
          assert.equal(await page.getByLabel("Private notes").inputValue(), "Private");
          assert.equal(await page.getByLabel("Email (optional)").inputValue(), "customer@example.test");
          await page.getByRole("button", { name: "Load more customers" }).click();
          await page.getByText("Older record", { exact: true }).waitFor();
          assert.equal(await page.getByRole("button", { name: "Load more customers" }).count(), 0);
        } else {
          await page.getByRole("alert").getByText("Private customer records are not enabled.").waitFor();
          assert.equal(await page.getByRole("button", { name: "Save customer" }).count(), 0);
        }
      } finally { await page.close(); }
    }
    console.log("Contractor CRM UI availability and follow-up editing checks passed");
  } finally { await browser.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
