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
    const source = ts.transpileModule(
      readFileSync(join(process.cwd(), "components", "contractor", "UnreadProjectConversations.tsx"), "utf8"),
      { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } },
    ).outputText;
    for (const scenario of ["unread", "empty", "error", "invalid"]) {
      const page = await browser.newPage();
      try {
        await page.setContent('<div id="root"></div>');
        await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
        await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
        await page.addScriptTag({
          content: `
            window.requests = [];
            window.fetch = async (url, options) => {
              window.requests.push({ url, method: options?.method || "GET" });
              const scenario = ${JSON.stringify(scenario)};
              const data = scenario === "unread"
                ? [{ id: "ignored", job: { title: "Read" }, unreadCount: 0 },
                  ...Array.from({ length: 6 }, (_, index) => ({ id: index === 0 ? "project / 1" : "project-" + index, job: { title: "Job " + index }, unreadCount: index + 1 }))]
                : scenario === "invalid" ? [{ id: "bad", unreadCount: 1 }] : [];
              return { ok: scenario !== "error", json: async () => data };
            };
            const exports = {};
            const require = (name) => {
              if (name === "react") return window.React;
              if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children) };
              throw new Error("Unexpected import: " + name);
            };
            ${source}
            ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default, { userId: "user / 1" }));
          `,
        });
        if (scenario === "unread") {
          const first = page.getByRole("link", { name: "Job 0" });
          await first.waitFor();
          assert.equal(await first.getAttribute("href"), "/conversations?conversationId=project%20%2F%201");
          assert.equal(await page.getByText("1 unread message", { exact: true }).count(), 1);
          assert.equal(await page.getByText("5 unread messages", { exact: true }).count(), 1);
          assert.equal(await page.getByRole("link", { name: "Job 5" }).count(), 0);
          assert.equal(await page.getByRole("link", { name: "Read" }).count(), 0);
        } else if (scenario === "empty") {
          await page.getByText("No unread project conversations.").waitFor();
        } else {
          await page.getByRole("alert").getByText(scenario === "error"
            ? "Unable to load project conversations."
            : "The project conversation response is invalid.").waitFor();
        }
        assert.deepEqual(await page.evaluate(() => (window as unknown as { requests: unknown[] }).requests), [
          { url: "/api/conversations?userId=user%20%2F%201", method: "GET" },
        ]);
      } finally {
        await page.close();
      }
    }
    console.log("Unread project conversation dashboard checks passed.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
