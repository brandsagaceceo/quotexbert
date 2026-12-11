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
    const code = ts.transpileModule(readFileSync("components\\homeowner\\PropertyDocuments.tsx", "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      let docs = [];
      window.calls = [];
      window.fetch = async (url, options = {}) => {
        window.calls.push({ url, method: options.method || "GET", type: options.headers?.["Content-Type"], body: typeof options.body === "string" ? JSON.parse(options.body) : null });
        if (options.method === "POST" && url.endsWith("/documents")) {
          docs.push({ ...JSON.parse(options.body), id: "doc1", state: "pending" });
          return { ok: true, json: async () => ({ document: { id: "doc1" } }) };
        }
        if (options.method === "POST") docs[0].state = "active";
        if (options.method === "DELETE") docs = [];
        return { ok: true, json: async () => ({ documents: docs, nextCursor: null, cleanupQueued: options.method === "DELETE" }) };
      };
      window.confirm = () => true;
      const require = (name) => { if (name === "react") return window.React; throw new Error(name); };
      const exports = {};
      ${code}
      const root = ReactDOM.createRoot(document.getElementById("root"));
      root.render(React.createElement(exports.default, { propertyId: "p1", projects: [{ id: "project1", title: "Kitchen" }] }));
      window.renderProjectFiles = () => root.render(React.createElement(exports.default, { key: "project", propertyId: "p1", projects: [{ id: "project1", title: "Kitchen" }], onlyProjectId: "project1" }));
    ` });
    await page.getByLabel("Title").fill("Kitchen progress");
    await page.getByRole("combobox").first().selectOption("progress_photo");
    await page.getByRole("combobox").last().selectOption("project1");
    await page.getByLabel("Date (optional)").fill("2026-02-28");
    await page.getByLabel("File", { exact: true }).setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from("photo") });
    await page.getByRole("button", { name: "Save private file" }).click();
    await page.getByText("Kitchen progress — Progress photo — 2026-02-28").waitFor();
    await page.getByText("Project: Kitchen").waitFor();
    assert.equal(await page.getByRole("link", { name: "Download" }).getAttribute("href"), "/api/homeowner/properties/p1/documents/doc1");
    await page.getByRole("button", { name: "Remove" }).click();
    await page.getByText("Kitchen progress", { exact: false }).waitFor({ state: "detached" });
    await page.getByText("Physical deletion is not immediate.", { exact: false }).waitFor();
    await page.evaluate(() => (window as unknown as { renderProjectFiles: () => void }).renderProjectFiles());
    await page.getByLabel("Title").fill("Project invoice");
    await page.getByLabel("File", { exact: true }).setInputFiles({ name: "invoice.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") });
    await page.getByRole("button", { name: "Save private file" }).click();
    await page.getByText("Project invoice — Invoice").waitFor();
    const calls = await page.evaluate(() => (window as unknown as { calls: Array<{ url: string; method: string; type?: string; body: { projectId: string } | null }> }).calls);
    assert.ok(calls.some((call) => call.url.endsWith("/documents/doc1") && call.method === "POST" && call.type === "image/png"));
    assert.ok(calls.some((call) => call.url.endsWith("/documents/doc1") && call.method === "DELETE"));
    assert.ok(calls.some((call) => call.url.endsWith("?projectId=project1") && call.method === "GET"));
    assert.ok(calls.some((call) => call.url.endsWith("/documents") && call.method === "POST" && call.body?.projectId === "project1"));
    console.log("Private photo upload and removal work at mobile width");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
