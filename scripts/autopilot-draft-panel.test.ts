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
    const source = readFileSync(
      join(
        process.cwd(),
        "components",
        "contractor",
        "AutoPilotDraftPanel.tsx",
      ),
      "utf8",
    );
    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        jsx: ts.JsxEmit.React,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText;
    await page.addScriptTag({
      content: `
        window.responses = {};
        window.fetch = async (url) => {
          const id = new URL(url, "https://example.test").searchParams.get("conversationId");
          const data = window.responses[id];
          const status = data.httpStatus || 200;
          return { ok: status === 200, status, json: async () => data };
        };
        const exports = {};
        const require = () => window.React;
        ${compiled}
        const Panel = exports.default;
        function App() {
          const [id, setId] = React.useState("first");
          const [message, setMessage] = React.useState("");
          return React.createElement("div", null,
            React.createElement("button", { onClick: () => setId("second") }, "Switch conversation"),
            React.createElement("textarea", { value: message, onChange: e => setMessage(e.target.value) }),
            React.createElement(Panel, { key: id, conversationId: id, onUseDraft: setMessage, composerOccupied: Boolean(message.trim()) })
          );
        }
        window.responses.first = { enabled: true, recentActivity: [] };
        window.responses.second = { enabled: true, recentActivity: [] };
        ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(App));
      `,
    });
    await page.getByText("No drafts yet.").waitFor();
    await page.evaluate(() => {
      (
        window as unknown as { responses: Record<string, unknown> }
      ).responses.first = {
        enabled: true,
        recentActivity: [
          {
            id: "draft-1",
            status: "drafted",
            draftContent: "A private draft",
            creditsCharged: 2,
            createdAt: "2026-12-08T00:00:00Z",
          },
        ],
      };
    });
    await page.getByRole("button", { name: "Refresh drafts" }).click();
    await page.getByText("A private draft").waitFor();
    await page.locator("textarea").fill("My unsent message");
    const useDraft = page.getByRole("button", {
      name: "Review in message composer",
    });
    assert.equal(await useDraft.isDisabled(), true);
    assert.equal(
      await page.locator("textarea").inputValue(),
      "My unsent message",
    );
    await page.locator("textarea").fill("");
    await useDraft.click();
    assert.equal(
      await page.locator("textarea").inputValue(),
      "A private draft",
    );
    await page.getByRole("button", { name: "Switch conversation" }).click();
    await page.getByText("No drafts yet.").waitFor();
    assert.equal(await page.locator("article").count(), 0);
    await page.evaluate(() => {
      (
        window as unknown as { responses: Record<string, unknown> }
      ).responses.second = { httpStatus: 500, error: "Could not load drafts." };
    });
    await page.getByRole("button", { name: "Refresh drafts" }).click();
    await page.getByRole("alert").getByText("Could not load drafts.").waitFor();
    await page.evaluate(() => {
      (
        window as unknown as { responses: Record<string, unknown> }
      ).responses.second = { enabled: true, recentActivity: [] };
    });
    await page.getByRole("button", { name: "Refresh drafts" }).click();
    await page.getByText("No drafts yet.").waitFor();
    assert.equal(await page.getByRole("alert").count(), 0);
    console.log("AutoPilot draft panel integration checks passed.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
