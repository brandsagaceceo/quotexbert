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
    const attachments = compile(join(process.cwd(), "lib", "conversations", "attachments.ts"));
    const approvalPanel = compile(join(process.cwd(), "components", "contractor", "ContractorAiEstimateApprovalPanel.tsx"));
    const conversationImage = compile(join(process.cwd(), "components", "ConversationMessageImage.tsx"));
    const source = compile(join(process.cwd(), "app", "conversations", "page.tsx"));

    async function render(id: string, imageEnabled = false) {
      await page.goto(`https://example.test/conversations?conversationId=${id}`);
      await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
      await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
      await page.addScriptTag({
        content: `
          window.messagePosts = [];
          window.markReadFails = true;
          window.failImageOnce = true;
          window.fetch = async (url, options) => {
            if (options?.method === "POST") {
              const body = options.body instanceof FormData
                ? { senderId: options.body.get("senderId"), receiverId: options.body.get("receiverId"), content: options.body.get("content"), image: options.body.get("image").name, requestId: options.body.get("requestId") }
                : JSON.parse(options.body);
              window.messagePosts.push({ url, body });
              if (url === "/api/conversations/owned/messages") {
                if (window.failImageOnce) {
                  window.failImageOnce = false;
                  return { ok: false, json: async () => ({ error: "Try again." }) };
                }
                return { ok: true, json: async () => ({ id: "image-message", content: body.content, senderId: "contractor", receiverId: "owner", createdAt: "2099-12-10T12:00:00Z", attachments: JSON.stringify(["conversation-images/owned/photo.png"]), sender: { id: "contractor", name: "Contractor", email: "" } }) };
              }
            }
            if (url === "/api/messages/mark-read") {
              return { ok: !window.markReadFails, json: async () => ({ success: !window.markReadFails, markedAsRead: 1 }) };
            }
            if (url.startsWith("/api/contractor/ai-task-approvals?")) {
              const task = (id, credits) => ({ taskId: id, status: "pending", maxCredits: credits, availableCredits: 100, fundingPlan: {}, expiresAt: "2099-12-10T12:00:00Z", creditsCharged: 0, quote: null });
              if (url.includes("conversationId=other")) {
                return new Promise((resolve) => { window.releaseOtherApproval = () => resolve({ ok: true, json: async () => ({ tasks: [task("other-task", 9)] }) }); });
              }
              return { ok: true, json: async () => ({ tasks: [task("owned-task", 5)] }) };
            }
            return { ok: true, headers: new Headers({ "X-Conversation-Image-Uploads": ${JSON.stringify(imageEnabled ? "enabled" : "disabled")} }), json: async () =>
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
            }] : [] };
          };
          const helperExports = {};
          { const exports = helperExports; ${helper} }
          const attachmentExports = {};
          { const exports = attachmentExports; ${attachments} }
          const approvalExports = {};
          const imageExports = {};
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
            if (name === "@/lib/conversations/attachments") return attachmentExports;
            if (name === "@/components/contractor/ContractorAiEstimateApprovalPanel") return approvalExports;
            if (name === "@/components/ConversationMessageImage") return imageExports;
            if (name.includes("@heroicons/")) return new Proxy({}, { get: () => Empty });
            if (name.startsWith("@/components/")) return { default: Empty };
            throw new Error("Unexpected import: " + name);
          };
          { const exports = approvalExports; ${approvalPanel} }
          { const exports = imageExports; ${conversationImage} }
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
    await page.getByPlaceholder("Type your message...").fill("Keep this message");
    assert.equal(await page.getByRole("button", { name: "Send Message" }).isDisabled(), true);
    await page.getByPlaceholder("Type your message...").press("Enter");
    await page.getByRole("alert").getByText(/Images cannot currently be sent/).waitFor();
    assert.deepEqual(await page.evaluate(() => (window as unknown as { messagePosts: string[] }).messagePosts), []);
    assert.equal(await page.getByPlaceholder("Type your message...").inputValue(), "Keep this message");
    await page.getByRole("button", { name: "Remove image" }).click();
    await page.getByPlaceholder("Type your message...").fill("");
    assert.equal(await back.isDisabled(), false);
    await page.getByText("5 AI credits", { exact: true }).waitFor();
    await back.click();
    assert.equal(await back.count(), 0);
    assert.equal(await page.getByRole("button", { name: /Homeowner.*Kitchen/ }).count(), 1);
    await other.click();
    assert.equal(await page.getByText("5 AI credits", { exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Approve and generate draft" }).count(), 0);
    await page.waitForFunction(() => typeof (window as unknown as { releaseOtherApproval?: () => void }).releaseOtherApproval === "function");
    await page.evaluate(() => (window as unknown as { releaseOtherApproval: () => void }).releaseOtherApproval());
    await page.getByText("9 AI credits", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Mark conversation as read" }).click();
    await page.getByRole("alert").getByText("Could not mark this conversation as read. Please try again.").waitFor();
    await page.evaluate(() => { (window as unknown as { markReadFails: boolean }).markReadFails = false; });
    await page.getByRole("button", { name: "Mark conversation as read" }).click();
    await page.getByRole("status").getByText("Conversation marked as read.").waitFor();
    assert.deepEqual(await page.evaluate(() => (window as unknown as { messagePosts: unknown[] }).messagePosts), [
      { url: "/api/messages/mark-read", body: { conversationId: "other", userId: "contractor" } },
      { url: "/api/messages/mark-read", body: { conversationId: "other", userId: "contractor" } },
    ]);
    await render("owned", true);
    await page.getByRole("button", { name: "Back to messages" }).waitFor();
    await page.locator('input[type="file"]').setInputFiles({
      name: "photo.png", mimeType: "image/png", buffer: Buffer.from("photo"),
    });
    await page.getByText(/Photos are private to the conversation/).waitFor();
    await page.getByPlaceholder("Type your message...").fill("Please review");
    await page.getByRole("button", { name: "Send Message" }).click();
    await page.getByRole("alert").getByText("Try again.").waitFor();
    await page.getByRole("button", { name: "Send Message" }).click();
    const imageLink = page.getByRole("link", { name: "Open original conversation photo" });
    await imageLink.waitFor();
    assert.equal(await imageLink.getAttribute("href"), "/api/conversations/owned/messages/image-message/image");
    const imagePosts = await page.evaluate(() => (window as unknown as {
      messagePosts: Array<{ url: string; body: { requestId: string; senderId: string; receiverId: string; content: string; image: string } }>;
    }).messagePosts);
    assert.equal(imagePosts.length, 2);
    assert.ok(imagePosts[0] && imagePosts[1]);
    assert.match(imagePosts[0].body.requestId, /^[0-9a-f-]{36}$/);
    assert.deepEqual(imagePosts[1], imagePosts[0]);
    assert.equal(imagePosts[0].url, "/api/conversations/owned/messages");
    assert.equal(imagePosts[0].body.content, "Please review");
    assert.equal(imagePosts[0].body.image, "photo.png");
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
