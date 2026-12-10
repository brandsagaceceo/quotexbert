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
    const page = await browser.newPage();
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    const source = readFileSync(join(process.cwd(), "components", "contractor", "AutoPilotDashboardControl.tsx"), "utf8");
    const compiled = ts.transpileModule(source, {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS },
    }).outputText;
    await page.addScriptTag({
      content: `
        window.fetch = async (url) => ({
          ok: true,
          json: async () => url.includes("ai-credits") ? {} : {
            enabled: false,
            settings: { enabled: false, autoReplyEnabled: false },
            creditStatus: null,
            recentActivity: [
              { id: "1", status: "drafted", conversationId: "owned / 1", jobTitle: "Kitchen", handoffReason: null, createdAt: "2026-12-10T12:00:00Z" },
              { id: "2", status: "handoff", conversationId: "owned-2", jobTitle: "Bathroom", handoffReason: "A newer message arrived.", createdAt: "2026-12-10T13:00:00Z" },
              { id: "3", status: "replied", conversationId: "owned-3", jobTitle: "Completed reply", handoffReason: null, createdAt: "2026-12-10T14:00:00Z" }
            ]
          }
        });
        const exports = {};
        const require = (name) => {
          if (name === "react") return window.React;
          if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children) };
          if (name.includes("contractor-autopilot/policy")) return { resolveAutoPilotMode: () => "off" };
          throw new Error("Unexpected import: " + name);
        };
        ${compiled}
        ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default));
      `,
    });
    const draft = page.getByRole("link", { name: "Private draft: Kitchen" });
    await draft.waitFor();
    assert.equal(await draft.getAttribute("href"), "/conversations?conversationId=owned%20%2F%201");
    assert.equal(await page.getByRole("link", { name: "Human handoff: Bathroom" }).count(), 1);
    assert.equal(await page.getByText("A newer message arrived.").count(), 1);
    assert.equal(await page.getByText("2026-12-10 13:00:00 UTC").count(), 1);
    assert.equal(await page.getByText("Completed reply").count(), 0);
    assert.equal(await page.getByText("Recent activity may already have been handled.", { exact: false }).count(), 1);
    console.log("AutoPilot dashboard activity checks passed.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
