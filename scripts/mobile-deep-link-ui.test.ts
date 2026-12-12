import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import ts from "typescript";

function compile(path: string) {
  return ts.transpileModule(readFileSync(join(process.cwd(), path), "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS },
  }).outputText;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      window.paths = [];
      window.removed = 0;
      window.platform = "ios";
      window.listenersAdded = 0;
      window.appListener = null;
      window.completeLaunch = null;
      const modules = {
        "react": window.React,
        "next/navigation": { useRouter: () => window.router },
        "@capacitor/core": { Capacitor: { getPlatform: () => window.platform } },
        "@capacitor/app": { App: {
          addListener: async (_name, listener) => {
            window.listenersAdded++;
            window.appListener = listener;
            return { remove: async () => { window.removed++; } };
          },
          getLaunchUrl: () => new Promise(resolve => { window.completeLaunch = resolve; })
        } }
      };
      window.router = { push: value => window.paths.push(value) };
      const load = (name, source) => {
        const module = { exports: {} };
        const require = dependency => {
          if (modules[dependency]) return modules[dependency];
          throw new Error("Unexpected import: " + dependency);
        };
        new Function("module", "exports", "require", "React", source)(
          module, module.exports, require, window.React
        );
        modules[name] = module.exports;
      };
      load("@/lib/mobile-deep-link", ${JSON.stringify(compile("lib\\mobile-deep-link.ts"))});
      load("mobile", ${JSON.stringify(compile("components\\MobileDeepLinks.tsx"))});
      window.mobileComponent = modules.mobile.default;
      window.root = ReactDOM.createRoot(document.getElementById("root"));
      window.root.render(React.createElement(modules.mobile.default));
    ` });
    await page.waitForFunction(() => typeof Reflect.get(window, "completeLaunch") === "function");
    await page.evaluate(() => {
      Reflect.get(window, "appListener")({ url: "https://www.quotexbert.com/messages" });
      Reflect.get(window, "appListener")({ url: "https://attacker.test/messages" });
      Reflect.get(window, "completeLaunch")({ url: "https://www.quotexbert.com/feed" });
    });
    await page.waitForTimeout(20);
    assert.deepEqual(await page.evaluate(() => Reflect.get(window, "paths")), ["/messages"]);
    await page.evaluate(() => Reflect.get(window, "root").unmount());
    await page.waitForFunction(() => Reflect.get(window, "removed") === 1);
    await page.evaluate(() => {
      Reflect.set(window, "completeLaunch", null);
      const react = Reflect.get(window, "React");
      const root = Reflect.get(Reflect.get(window, "ReactDOM"), "createRoot")(document.getElementById("root"));
      Reflect.set(window, "root", root);
      root.render(react.createElement(Reflect.get(window, "mobileComponent")));
    });
    await page.waitForFunction(() => typeof Reflect.get(window, "completeLaunch") === "function");
    await page.evaluate(() => Reflect.get(window, "completeLaunch")({ url: "https://www.quotexbert.com/feed" }));
    await page.waitForFunction(() => Reflect.get(window, "paths").length === 2);
    await page.evaluate(() => Reflect.get(window, "appListener")({ url: "https://www.quotexbert.com/homeowner/saved-projects" }));
    assert.deepEqual(await page.evaluate(() => Reflect.get(window, "paths")), ["/messages", "/feed", "/homeowner/saved-projects"]);
    await page.evaluate(() => Reflect.get(window, "root").unmount());
    await page.waitForFunction(() => Reflect.get(window, "removed") === 2);
    await page.evaluate(() => {
      Reflect.set(window, "platform", "web");
      const root = Reflect.get(Reflect.get(window, "ReactDOM"), "createRoot")(document.getElementById("root"));
      Reflect.set(window, "root", root);
      root.render(Reflect.get(window, "React").createElement(Reflect.get(window, "mobileComponent")));
    });
    await page.waitForTimeout(20);
    assert.equal(await page.evaluate(() => Reflect.get(window, "listenersAdded")), 2);
    await page.evaluate(() => Reflect.get(window, "root").unmount());
    console.log("Mobile deep-link lifecycle test passed.");
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
