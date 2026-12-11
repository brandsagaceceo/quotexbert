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
    const code = ts.transpileModule(readFileSync("components\\JobProgressPhotos.tsx", "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      let photos = [{ id: "p1", title: "Kitchen progress", kind: "progress_photo", occurredOn: "2026-02-28", createdAt: "2026-03-01T00:00:00Z" }];
      let role = "homeowner";
      let allowed = false;
      window.calls = [];
      window.fetch = async (url, options = {}) => {
        window.calls.push({ url, method: options.method || "GET", body: typeof options.body === "string" ? options.body : null });
        if (url.endsWith("/upload-permission")) {
          allowed = options.method === "POST";
          return { ok: true, json: async () => ({ success: true }) };
        }
        if (url.endsWith("/uploads")) return { ok: true, json: async () => ({ document: { id: "p2" } }) };
        if (url.endsWith("/uploads/p2")) {
          photos.push({ id: "p2", title: "Contractor progress", kind: "progress_photo", occurredOn: "2026-03-02", createdAt: "2026-03-02T00:00:00Z" });
          return { ok: true, json: async () => ({ success: true }) };
        }
        if (options.method === "DELETE") photos = [];
        return { ok: true, json: async () => ({ photos, role, uploadAvailable: true, canManageUploads: role === "homeowner", uploadAllowed: allowed, canUpload: role === "contractor" && allowed, nextCursor: null }) };
      };
      window.confirm = () => true;
      const require = (name) => { if (name === "react") return window.React; throw new Error(name); };
      const exports = {};
      ${code}
      const root = ReactDOM.createRoot(document.getElementById("root"));
      root.render(React.createElement(exports.default, { jobId: "job1", key: "owner" }));
      window.renderContractor = () => { role = "contractor"; root.render(React.createElement(exports.default, { jobId: "job1", key: "contractor" })); };
    ` });
    await page.getByText("Kitchen progress").waitFor();
    await page.getByText("Progress · 2026-02-28").waitFor();
    assert.equal(await page.getByRole("link", { name: "Download original" }).getAttribute("href"), "/api/jobs/job1/progress-photos/p1");
    await page.getByRole("button", { name: "Allow contractor uploads" }).click();
    await page.getByRole("button", { name: "Revoke contractor uploads" }).waitFor();
    await page.getByRole("button", { name: "Stop sharing" }).click();
    await page.getByText("No photos are currently shared.").waitFor();
    await page.evaluate(() => (window as unknown as { renderContractor: () => void }).renderContractor());
    await page.getByLabel("Photo title").fill("Contractor progress");
    await page.getByLabel("Photo date (optional)").fill("2026-03-02");
    await page.getByLabel("Photo file").setInputFiles({ name: "work.png", mimeType: "image/png", buffer: Buffer.from([1, 2, 3]) });
    await page.getByRole("button", { name: "Add shared photo" }).click();
    await page.getByText("Contractor progress", { exact: true }).waitFor();
    await page.getByRole("status").getByText("The original photo was added", { exact: false }).waitFor();
    const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string; body: string }> }).calls);
    assert.ok(calls.some((call) => call.method === "DELETE" && call.url === "/api/jobs/job1/progress-photos" && JSON.parse(call.body).documentId === "p1"));
    assert.ok(calls.some((call) => call.method === "POST" && call.url.endsWith("/upload-permission")));
    assert.ok(calls.some((call) => call.method === "POST" && call.url.endsWith("/uploads") && JSON.parse(call.body).title === "Contractor progress"));
    console.log("Photo sharing, owner permission and contractor upload work at mobile width");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
