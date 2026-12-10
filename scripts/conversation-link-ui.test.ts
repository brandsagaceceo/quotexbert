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
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route("https://example.test/**", (route) =>
      route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
    );
    const compile = (path: string) => ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const helper = compile(join(process.cwd(), "lib", "conversations", "requested-conversation.ts"));
    const source = compile(join(process.cwd(), "app", "conversations", "page.tsx"));

    async function render(id: string) {
      await page.goto(`https://example.test/conversations?conversationId=${id}`);
      await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
      await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
      await page.addScriptTag({
        content: `
          window.fetch = async (url) => ({ ok: true, json: async () =>
            url.startsWith("/api/conversations?") ? [{
              id: "owned", jobId: "job", job: { title: "Kitchen", budget: "" },
              homeowner: { id: "owner", name: "Homeowner", email: "" },
              contractor: { id: "contractor", name: "Contractor", email: "" },
              otherParticipant: { id: "owner", name: "Homeowner", email: "" },
              status: "active", lastMessage: null, unreadCount: 0
            }, {
              id: "other", jobId: "job-2", job: { title: "Bathroom", budget: "" },
              homeowner: { id: "owner-2", name: "Other homeowner", email: "" },
              contractor: { id: "contractor", name: "Contractor", email: "" },
              otherParticipant: { id: "owner-2", name: "Other homeowner", email: "" },
              status: "active", lastMessage: null, unreadCount: 0
            }] : [] });
          const helperExports = {};
          { const exports = helperExports; ${helper} }
          const exports = {};
          const Empty = () => null;
          const user = { id: "contractor", role: "contractor" };
          const require = (name) => {
            if (name === "react") return window.React;
            if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children) };
            if (name === "next/navigation") return { useRouter: () => ({ push: () => {} }) };
            if (name === "@/lib/hooks/useAuth") return { useAuth: () => ({ authUser: user }) };
            if (name === "@/lib/hooks/useMessageNotifications") return { useMessageNotifications: () => ({ notifyNewMessage: () => {}, notificationPermission: "denied", requestNotificationPermission: () => {} }) };
            if (name === "@/lib/conversations/requested-conversation") return helperExports;
            if (name.includes("@heroicons/")) return new Proxy({}, { get: () => Empty });
            if (name.startsWith("@/components/")) return { default: Empty };
            throw new Error("Unexpected import: " + name);
          };
          ${source}
          ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default));
        `,
      });
    }

    await render("owned");
    const back = page.getByRole("button", { name: "Back to messages" });
    await back.waitFor();
    assert.match(await back.locator("xpath=ancestor::div[contains(@class,'lg:col-span-2')]").getAttribute("class") ?? "", /\bflex\b/);
    await page.getByPlaceholder("Type your message...").fill("Private unsent message");
    assert.equal(await back.isDisabled(), true);
    const other = page.getByRole("button", { name: /Other homeowner.*Bathroom/ });
    assert.equal(await other.isDisabled(), true);
    await page.getByPlaceholder("Type your message...").fill("");
    assert.equal(await back.isDisabled(), false);
    await page.locator('input[type="file"]').setInputFiles({
      name: "photo.png",
      mimeType: "image/png",
      buffer: Buffer.from("photo"),
    });
    await page.getByAltText("Preview").waitFor();
    assert.equal(await back.isDisabled(), true);
    assert.equal(await other.isDisabled(), true);
    await page.getByAltText("Preview").locator("..").locator("button").click();
    assert.equal(await back.isDisabled(), false);
    await back.click();
    assert.equal(await back.count(), 0);
    assert.equal(await page.getByRole("button", { name: /Homeowner.*Kitchen/ }).count(), 1);
    await render("not-owned");
    await page.getByRole("alert").getByText("This conversation is unavailable in your messages.").waitFor();
    assert.equal(await page.getByRole("button", { name: "Back to messages" }).count(), 0);
    console.log("Conversation deep-link UI checks passed.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
