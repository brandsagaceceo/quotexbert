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
    page.on("pageerror", (error) => console.error("Page error:", error));
    page.on("console", (message) => { if (message.type() === "error") console.error(message.text()); });
    await page.route("https://example.test/**", (route) =>
      route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
    );
    await page.goto("https://example.test/messages");
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    const compile = (path: string) => ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const image = compile(join(process.cwd(), "components", "ConversationMessageImage.tsx"));
    const chat = compile(join(process.cwd(), "components", "Chat.tsx"));
    await page.addScriptTag({ content: `
      const process = { env: { NODE_ENV: "test" } };
      window.fetch = async (url) => ({
        ok: true,
        json: async () => url.startsWith("/api/threads/") ? { messages: [{
          id: "message", body: "Please review", imageConversationId: "conversation",
          createdAt: "2099-12-10T12:00:00Z",
          fromUser: { id: "owner", name: "Homeowner", email: "owner@example.test" },
          toUser: { id: "contractor", name: "Contractor", email: "contractor@example.test" }
        }] } : {}
      });
      const imageExports = {};
      const exports = {};
      const require = (name) => {
        if (name === "react") return window.React;
        if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children) };
        if (name === "@/lib/hooks/useMessageNotifications") return { useMessageNotifications: () => ({ notifyNewMessage: () => {} }) };
        if (name === "@/lib/visible-polling") return { startVisiblePolling: () => () => {} };
        if (name === "@/lib/quote-context") return { getAutoDraftQuoteState: () => ({}) };
        if (name === "@/components/ConversationMessageImage") return imageExports;
        if (name.startsWith("@/components/")) return new Proxy({}, { get: () => () => null });
        throw new Error("Unexpected import: " + name);
      };
      { const exports = imageExports; ${image} }
      ${chat}
      const thread = { id: "conversation", lead: {
        id: "job", title: "Kitchen", homeowner: { id: "owner", name: "Homeowner", email: "owner@example.test" },
        contractor: { id: "contractor", name: "Contractor", email: "contractor@example.test" }
      } };
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default, { thread, currentUserId: "contractor" }));
    ` });
    const link = page.getByRole("link", { name: "Open original conversation photo" });
    await link.waitFor();
    assert.equal(await link.getAttribute("href"), "/api/conversations/conversation/messages/message/image");
    assert.equal(await page.getByText("Please review").count(), 1);
    console.log("Conversation image inbox rendering passed.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
