import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import ts from "typescript";

async function main() {
  const source = ts.transpileModule(readFileSync(join(process.cwd(), "components", "MobilePrivacyControls.tsx"), "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      window.platform = "ios";
      window.permission = "prompt";
      window.checks = 0;
      window.requests = 0;
      const modules = {
        "react": window.React,
        "next/link": { __esModule: true, default: ({ children, ...props }) => React.createElement("a", props, children) },
        "@capacitor/core": { Capacitor: { getPlatform: () => window.platform } },
        "@capacitor/push-notifications": { PushNotifications: {
          checkPermissions: async () => {
            window.checks++;
            if (window.permission === "error") throw Error("unavailable");
            return { receive: window.permission };
          },
          requestPermissions: async () => { window.requests++; },
          register: async () => { window.requests++; }
        } }
      };
      const module = { exports: {} };
      const require = dependency => {
        if (modules[dependency]) return modules[dependency];
        throw Error("Unexpected import: " + dependency);
      };
      new Function("module", "exports", "require", "React", ${JSON.stringify(source)})(
        module, module.exports, require, window.React
      );
      window.mobileComponent = module.exports.default;
      window.root = ReactDOM.createRoot(document.getElementById("root"));
      window.root.render(React.createElement(window.mobileComponent));
    ` });
    await page.getByText("Notification permission: Not requested.").waitFor();
    assert.equal(await page.getByText("Push delivery is not available yet.", { exact: false }).count(), 1);
    assert.equal(await page.getByRole("link", { name: "Privacy policy" }).getAttribute("href"), "/privacy");
    await page.evaluate(() => {
      Reflect.set(window, "permission", "denied");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.getByText("Notification permission: Denied.").waitFor();
    await page.evaluate(() => {
      Reflect.set(window, "permission", "error");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.getByRole("alert").waitFor();
    assert.equal(await page.evaluate(() => Reflect.get(window, "requests")), 0);
    await page.evaluate(() => {
      Reflect.get(window, "root").unmount();
      Reflect.set(window, "platform", "web");
      const root = Reflect.get(Reflect.get(window, "ReactDOM"), "createRoot")(document.getElementById("root"));
      Reflect.set(window, "root", root);
      root.render(Reflect.get(window, "React").createElement(Reflect.get(window, "mobileComponent")));
    });
    await page.waitForTimeout(20);
    assert.equal(await page.getByRole("region", { name: "iOS privacy and permissions" }).count(), 0);
    assert.equal(await page.evaluate(() => Reflect.get(window, "checks")), 3);
    console.log("iOS privacy controls test passed.");
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
