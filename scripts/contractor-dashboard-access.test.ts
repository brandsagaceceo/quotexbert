import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import ts from "typescript";

async function main() {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : {}),
  });
  try {
    const source = readFileSync(
      join(process.cwd(), "app", "contractor", "dashboard", "page.tsx"),
      "utf8",
    );
    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        jsx: ts.JsxEmit.React,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText;
    const page = await browser.newPage();
    try {
      await page.setContent('<div id="root"></div>');
      await page.addScriptTag({
        path: join(
          dirname(require.resolve("react")),
          "umd",
          "react.development.js",
        ),
      });
      await page.addScriptTag({
        path: join(
          dirname(require.resolve("react-dom")),
          "umd",
          "react-dom.development.js",
        ),
      });
      await page.addScriptTag({
        content: `
        window.fetch = async (url) => {
          if (url.indexOf("/api/contractors/") === 0) return { ok: true, json: async () => ({ success: true, contractor: { companyName: "Sample Renovation", verified: true } }) };
          if (url.indexOf("/api/jobs?") === 0) return { ok: true, json: async () => ({ jobs: [] }) };
          if (url.indexOf("/api/threads?") === 0) return { ok: true, json: async () => ({ threads: [] }) };
          throw new Error("Unexpected request: " + url);
        };
        const exports = {};
        const nullComponent = () => null;
        const router = { push: () => {} };
        const require = (name) => {
          if (name === "react") return window.React;
          if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children) };
          if (name === "next/navigation") return { useRouter: () => router };
          if (name === "@/lib/hooks/useAuth") return { useAuth: () => ({ authUser: { id: "contractor-1", name: "Sample Contractor", role: "contractor" }, isSignedIn: true, authLoading: false }) };
          if (name === "@/components/ui/LoadingState") return { default: nullComponent };
          if (name === "@/components/ContractorMetricsCard" || name === "@/components/ContractorOnboardingChecklist" ||
              name === "@/components/contractor/AutoPilotDashboardControl" || name === "@/components/contractor/PendingEstimateApprovals" ||
              name === "@/components/contractor/QuoteFollowUpQueue" || name === "@/components/contractor/UnreadProjectConversations") {
            return { default: nullComponent, ContractorMetricsCard: nullComponent, ContractorOnboardingChecklist: nullComponent };
          }
          if (name === "date-fns") return { formatDistanceToNow: () => "" };
          if (name === "@/lib/urgency") return { calculateUrgency: () => "normal" };
          if (name === "@/lib/homeowner-dashboard") return { countUnreadMessages: () => 0 };
          if (name === "lucide-react") return new Proxy({}, { get: () => nullComponent });
          throw new Error("Unexpected import: " + name);
        };
        ${compiled}
        ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default));
      `,
      });

      await page
        .getByRole("heading", { name: "Contractor Virtual Office" })
        .waitFor();
      const links: Array<[string, string]> = [
        ["CRM & Customer Management", "/contractor/customers"],
        ["Calendar & Appointments", "/contractor/appointments"],
        ["Active Projects", "/profile?tab=accepted-jobs"],
        ["Quotes", "/contractor/quotes"],
        ["Job Finances & Receipts", "/profile?tab=accepted-jobs"],
        ["Credit Balances", "/contractor/subscriptions?tab=credits"],
      ];
      for (const [label, href] of links) {
        const card = page
          .locator("a")
          .filter({ has: page.getByText(label, { exact: true }) });
        await card.waitFor({ state: "visible" });
        assert.equal(await card.getAttribute("href"), href);
      }
    } finally {
      await page.close();
    }
    console.log("Contractor Virtual Office dashboard links passed");
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
