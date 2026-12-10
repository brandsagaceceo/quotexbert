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
    const source = readFileSync(join(process.cwd(), "components", "contractor", "PendingEstimateApprovals.tsx"), "utf8");
    const compiled = ts.transpileModule(source, {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS },
    }).outputText;
    for (const status of [200, 503, 500]) {
      const page = await browser.newPage();
      try {
        page.on("pageerror", (error) => console.error("Page error:", error));
        page.on("console", (message) => { if (message.type() === "error") console.error(message.text()); });
        await page.setContent('<div id="root"></div>');
        await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
        await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
        await page.addScriptTag({
          content: `
            window.requests = [];
            window.fetch = async (url, options) => {
              window.requests.push({ url, method: options?.method || "GET" });
              return {
                status: ${status}, ok: ${status === 200},
                json: async () => (${status === 200
                  ? JSON.stringify({ tasks: [{ taskId: "task", conversationId: "conv / 1", jobTitle: "Kitchen", maxCredits: 5, expiresAt: "2099-12-10T12:00:00Z" }] })
                  : JSON.stringify({ error: status === 503 ? "Approvals are disabled." : "Unable to load approvals." })}),
              };
            };
            const exports = {};
            const require = (name) => {
              if (name === "react") return window.React;
              if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children) };
              throw new Error("Unexpected import: " + name);
            };
            ${compiled}
            ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default));
          `,
        });
        if (status === 200) {
          const link = page.getByRole("link", { name: "Kitchen" });
          await link.waitFor();
          assert.equal(await link.getAttribute("href"), "/conversations?conversationId=conv%20%2F%201");
          assert.equal(await page.getByText(/Maximum 5 AI credits/).count(), 1);
        } else {
          await page.getByRole(status === 503 ? "status" : "alert")
            .getByText(status === 503 ? "Approvals are disabled." : "Unable to load approvals.").waitFor();
        }
        assert.deepEqual(await page.evaluate(() => (window as unknown as { requests: unknown[] }).requests), [
          { url: "/api/contractor/ai-task-approvals?summary=1", method: "GET" },
        ]);
      } finally {
        await page.close();
      }
    }
    console.log("Contractor approval summary UI checks passed.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
