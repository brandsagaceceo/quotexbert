import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import ts from "typescript";

async function main() {
  const source = ts.transpileModule(readFileSync(join(process.cwd(), "app", "_components", "site-header.tsx"), "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on("pageerror", error => console.error(error));
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      window.platform = "ios";
      window.role = "homeowner";
      const modules = {
        "react": window.React,
        "next/link": { __esModule: true, default: ({ children, onClick, ...props }) => React.createElement("a", {
          ...props, onClick: event => { event.preventDefault(); if (onClick) onClick(event); }
        }, children) },
        "@/lib/hooks/useAuth": { useAuth: () => ({ isSignedIn: true, authUser: { role: window.role } }) },
        "@/components/Logo": { __esModule: true, default: () => null },
        "@/components/NotificationBell": { __esModule: true, default: () => null },
        "@clerk/nextjs": { useClerk: () => ({ signOut: () => {} }) },
        "lucide-react": { ChevronDown: () => null },
        "@capacitor/core": { Capacitor: { getPlatform: () => window.platform } }
      };
      const module = { exports: {} };
      const require = dependency => {
        if (modules[dependency]) return modules[dependency];
        throw Error("Unexpected import: " + dependency);
      };
      new Function("module", "exports", "require", "React", ${JSON.stringify(source)})(
        module, module.exports, require, window.React
      );
      window.component = module.exports.default;
      window.root = null;
      window.mountHeader = () => {
        if (window.root) window.root.unmount();
        window.root = ReactDOM.createRoot(document.getElementById("root"));
        window.root.render(React.createElement(window.component));
      };
      window.mountHeader();
    ` });

    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await page.getByRole("button", { name: "Homeowner tools" }).click();
    assert.equal(await page.getByRole("link", { name: "Compare quotes" }).getAttribute("href"), "/homeowner/quotes");
    assert.equal(await page.getByRole("link", { name: "Saved projects" }).getAttribute("href"), "/homeowner/saved-projects");
    assert.equal(await page.getByRole("link", { name: "Design visualization" }).getAttribute("href"), "/visualizer");
    await page.getByRole("link", { name: "Saved projects" }).click();
    assert.equal(await page.getByRole("button", { name: "Open navigation menu" }).getAttribute("aria-expanded"), "false");

    await page.evaluate(() => {
      Reflect.set(window, "role", "contractor");
      Reflect.get(window, "mountHeader")();
    });
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await page.getByRole("button", { name: "Contractor tools" }).click();
    assert.equal(await page.getByRole("link", { name: "Virtual Office" }).getAttribute("href"), "/contractor/dashboard");
    assert.equal(await page.getByRole("link", { name: "Customers" }).getAttribute("href"), "/contractor/customers");
    assert.equal(await page.getByRole("link", { name: "Appointments" }).getAttribute("href"), "/contractor/appointments");
    assert.equal(await page.getByRole("link", { name: "Expenses and project finances" }).getAttribute("href"), "/profile?tab=accepted-jobs");
    assert.equal(await page.getByRole("button", { name: "Homeowner tools" }).count(), 0);

    await page.evaluate(() => {
      Reflect.set(window, "platform", "web");
      Reflect.get(window, "mountHeader")();
    });
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    assert.equal(await page.getByRole("button", { name: "Contractor tools" }).count(), 0);
    console.log("iOS role navigation test passed.");
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
