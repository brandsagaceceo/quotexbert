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
    const code = ts.transpileModule(readFileSync("app\\homeowner\\jobs\\[id]\\edit\\page.tsx", "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    for (const status of ["assigned", "in_progress"]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await page.setContent('<div id="root"></div>');
      await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
      await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
      await page.addScriptTag({ content: `
        const user = { id: "owner" };
        window.calls = [];
        window.confirm = (message) => { window.confirmation = message; return true; };
        window.fetch = async (url, options = {}) => {
          window.calls.push({ method: options.method || "GET", body: options.body ? JSON.parse(options.body) : null });
          return { ok: true, json: async () => ({ title: "Kitchen", description: "Work", category: "Kitchen", budget: "", city: "", province: "", photos: [], status: ${JSON.stringify(status)}, readOnly: false }) };
        };
        const wrap = ({ children, ...props }) => React.createElement("div", props, children);
        const require = (name) => {
          if (name === "react") return window.React;
          if (name === "@/lib/hooks/useAuth") return { useAuth: () => ({ user }) };
          if (name === "next/navigation") return { useRouter: () => ({ refresh() {}, push() {} }), useParams: () => ({ id: "job" }) };
          if (name === "@/components/ui/Card") return { Card: wrap, CardContent: wrap, CardHeader: wrap };
          if (name === "@/components/ui/Button") return { Button: ({ children, ...props }) => React.createElement("button", props, children) };
          if (name === "@/components/PhotoUpload") return { __esModule: true, default: ({ photos, onPhotosChange }) => React.createElement("button", { type: "button", onClick: () => onPhotosChange([...photos, "https://example.test/progress.jpg"]) }, "Add progress photo") };
          if (name === "@/lib/categories") return { SIMPLE_CATEGORIES: ["Kitchen"], normalizeCategory: (value) => value };
          throw new Error(name);
        };
        const exports = {};
        ${code}
        ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(exports.default));
      ` });
      await page.getByRole("button", { name: "Add progress photo" }).click();
      await page.getByRole("button", { name: "Save Changes" }).click();
      await page.waitForFunction(() => (window as unknown as { calls: Array<{ method: string }> }).calls.some((call) => call.method === "PATCH"));
      const result = await page.evaluate(() => ({
        calls: (window as unknown as { calls: Array<{ method: string; body: unknown }> }).calls,
        confirmation: (window as unknown as { confirmation: string }).confirmation,
      }));
      assert.match(result.confirmation, /contractors with access/);
      assert.deepEqual(result.calls.find((call) => call.method === "PATCH")?.body, { photos: ["https://example.test/progress.jpg"], expectedPhotos: [], confirmPhotoSharing: true });
      await page.close();
    }
    console.log("Assigned and in-progress jobs save only photos after sharing confirmation");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
