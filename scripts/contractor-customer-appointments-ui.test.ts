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
    const source = readFileSync(join(process.cwd(), "app", "contractor", "appointments", "page.tsx"), "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const key = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
    for (const enabled of [false, true]) {
      const page = await browser.newPage();
      try {
        await page.setContent('<div id="root"></div>');
        await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
        await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
        await page.addScriptTag({ content: `
          window.calls = [];
          window.confirm = () => true;
          window.fetch = async (url, options) => {
            const method = options?.method || "GET";
            window.calls.push({ url, method, body: options?.body ? JSON.parse(options.body) : null });
            if (!${enabled}) return { ok: false, json: async () => ({ error: "Appointment scheduling is unavailable." }) };
            if (method !== "GET") return { ok: true, json: async () => ({ success: true }) };
            if (url === "/api/contractor/customers") return { ok: true, json: async () => ({ customers: [{ id: "customer", name: "Customer" }], hasMoreCustomers: true, nextCustomerCursor: "customer" }) };
            if (url.startsWith("/api/contractor/customers?cursor=")) return { ok: true, json: async () => ({ customers: [{ id: "older", name: "Older customer" }], hasMoreCustomers: false, nextCustomerCursor: null }) };
            if (url === "/api/contractor/customers/customer/projects") return { ok: true, json: async () => ({ projects: [{ id: "project", title: "Kitchen", status: "draft" }], hasMore: false }) };
            if (url === "/api/contractor/customers/older/projects") return { ok: true, json: async () => ({ projects: [], hasMore: false }) };
            if (url.includes("cursor=")) return { ok: true, json: async () => (${JSON.stringify({
              appointments: [{ kind: "job", id: "later-job", startsAt: tomorrow.toISOString(), durationMinutes: 60, status: "requested", job: { id: "job", title: "Later project" } }],
              hasMore: false, nextCursor: null,
            })}) };
            return { ok: true, json: async () => (${JSON.stringify({
              appointments: [{ kind: "customer", id: "appointment", startsAt: tomorrow.toISOString(), durationMinutes: 60, status: "requested", officeType: "site_visit", note: "Visit", customer: { id: "customer", name: "Customer" }, privateProject: { id: "project", title: "Kitchen" } }],
              hasMore: true, nextCursor: "page-2", externalSchedulingEnabled: true, privateProjectAppointmentsEnabled: true,
            })}) };
          };
          const exports = {};
          const router = { push: () => {} };
          const require = (name) => {
            if (name === "react") return window.React;
            if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children) };
            if (name === "next/navigation") return { useRouter: () => router };
            if (name === "@/lib/hooks/useAuth") return { useAuth: () => ({ authUser: { id: "contractor", role: "contractor" }, isSignedIn: true, authLoading: false }) };
            if (name === "@/components/JobAppointments") return { JobAppointments: () => null };
            if (name === "@/components/contractor/CustomerAppointmentConfirmationLink") return { CustomerAppointmentConfirmationLink: () => null };
            if (name === "@/lib/job-appointments/ical") return { createAppointmentIcs: () => "" };
            throw new Error("Unexpected import: " + name);
          };
          ${compiled}
          ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default));
        ` });
        if (!enabled) {
          await page.getByRole("alert").getByText("Appointment scheduling is unavailable.").waitFor();
          assert.equal(await page.getByRole("button", { name: "Save appointment" }).count(), 0);
        } else {
          await page.getByRole("heading", { name: "Schedule a private customer" }).waitFor();
          await page.getByLabel("Month", { exact: true }).fill(key.slice(0, 7));
          await page.getByRole("button", { name: `${key}: 1 appointment` }).click();
          await page.getByRole("heading", { name: "Site visit — Customer" }).waitFor();
          await page.getByText("Project: Kitchen").waitFor();
          await page.getByLabel("Customer").selectOption("customer");
          await page.getByLabel("Private project (optional)").selectOption("project");
          await page.getByLabel("Date and time (your device time)").fill(`${key}T12:00`);
          await page.getByRole("button", { name: "Save appointment" }).click();
          await page.getByText("Appointment saved. No confirmation was sent.").waitFor();
          await page.getByRole("button", { name: "Load more customers" }).click();
          await page.getByLabel("Customer").selectOption("older");
          await page.getByLabel("Date and time (your device time)").fill(`${key}T12:30`);
          await page.getByRole("button", { name: "Save appointment" }).click();
          await page.waitForFunction(() => (window as unknown as { calls: Array<{ method: string; body: { customerId?: string } | null }> }).calls.some((call) =>
            call.method === "POST" && call.body?.customerId === "older"));
          await page.getByRole("button", { name: "Record customer confirmation" }).click();
          await page.getByText("Customer confirmation recorded. No message was sent.").waitFor();
          await page.getByRole("button", { name: "Reschedule" }).click();
          await page.getByLabel("New date and time (your device time)").fill(`${key}T13:00`);
          await page.getByRole("button", { name: "Save new time" }).click();
          await page.getByText("Appointment rescheduled. Confirm the new time with the customer separately; no message was sent.").waitFor();
          await page.getByRole("button", { name: "Load more appointments" }).click();
          await page.getByRole("heading", { name: "Later project" }).waitFor();
          assert.equal(await page.getByRole("button", { name: "Load more appointments" }).count(), 0);
          const later = new Date(tomorrow.getFullYear(), tomorrow.getMonth() + 2, 1);
          const laterKey = `${later.getFullYear()}-${String(later.getMonth() + 1).padStart(2, "0")}`;
          await page.getByLabel("Month", { exact: true }).fill(laterKey);
          await page.waitForFunction((expected) => (window as unknown as { calls: Array<{ url: string; method: string }> }).calls.some((call) =>
            call.method === "GET" && call.url.includes("/api/contractor/appointments?") && new URL(call.url, "http://localhost").searchParams.get("from") === expected), later.toISOString());
          const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string; body: { customerId?: string; privateProjectId?: string; action?: string } | null }> }).calls);
          assert.equal(calls.find((call) => call.method === "POST")?.body?.customerId, "customer");
          assert.equal(calls.find((call) => call.method === "POST")?.body?.privateProjectId, "project");
          assert.ok(calls.some((call) => call.method === "POST" && call.body?.customerId === "older"));
          assert.equal(calls.find((call) => call.method === "PATCH")?.body?.action, "confirm");
          assert.ok(calls.some((call) => call.method === "PATCH" && call.body?.action === "reschedule"));
          assert.ok(calls.every((call) => call.url.startsWith("/api/contractor/")));
        }
      } finally { await page.close(); }
    }
    console.log("Contractor customer calendar UI checks passed");
  } finally { await browser.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
