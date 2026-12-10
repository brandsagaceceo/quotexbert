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
    const source = readFileSync(join(process.cwd(), "components", "contractor", "AutoPilotConversationTakeover.tsx"), "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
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
            if (!${enabled}) return { status: 503, ok: false };
            const paused = method === "PUT" ? JSON.parse(options.body).paused : false;
            return { status: 200, ok: true, json: async () => ({ paused }) };
          };
          const exports = {};
          const require = (name) => {
            if (name === "react") return window.React;
            throw new Error("Unexpected import: " + name);
          };
          ${compiled}
          ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.AutoPilotConversationTakeover, { conversationId: "conversation-1" }));
        ` });
        if (!enabled) {
          await page.waitForFunction(() => (window as unknown as { calls: unknown[] }).calls.length === 1);
          assert.equal(await page.getByRole("button", { name: "Take over this conversation" }).count(), 0);
        } else {
          await page.getByRole("button", { name: "Take over this conversation" }).click();
          await page.getByText("Manual takeover is on", { exact: false }).waitFor();
          await page.getByRole("button", { name: "Allow AutoPilot again" }).click();
          await page.getByRole("button", { name: "Take over this conversation" }).waitFor();
          const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string; body: { paused: boolean } | null }> }).calls);
          assert.deepEqual(calls.map((call) => call.method), ["GET", "PUT", "PUT"]);
          assert.deepEqual(calls.slice(1).map((call) => call.body?.paused), [true, false]);
          assert.ok(calls.every((call) => call.url === "/api/conversations/conversation-1/autopilot-pause"));
        }
      } finally { await page.close(); }
    }
    console.log("Conversation takeover interface checks passed");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
