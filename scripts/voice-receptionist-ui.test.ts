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
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : {}),
  });
  try {
    const page = await browser.newPage();
    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({
      content: `
        const modules = {};
        const load = (name, source) => {
          const module = { exports: {} };
          const require = (dependency) => {
            if (dependency === "react") return window.React;
            if (modules[dependency]) return modules[dependency];
            throw new Error("Unexpected import: " + dependency);
          };
          new Function("module", "exports", "require", "React", source)(
            module, module.exports, require, window.React
          );
          modules[name] = module.exports;
        };
        load("@/lib/ai-assistant-navigation", ${JSON.stringify(compile("lib\\ai-assistant-navigation.ts"))});
        load("@/lib/voice-receptionist/receptionist", ${JSON.stringify(compile("lib\\voice-receptionist\\receptionist.ts"))});
        load("sandbox", ${JSON.stringify(compile("app\\admin\\voice-receptionist\\sandbox.tsx"))});
        ReactDOM.createRoot(document.getElementById("root")).render(
          React.createElement(modules.sandbox.default)
        );
      `,
    });
    await page.getByLabel("Greeting", { exact: true }).fill("Hello, fictional caller.");
    assert.equal(await page.getByText("Preview: Hello, fictional caller.").count(), 1);
    await page.getByLabel("Fictional request").fill("How do I post a job?");
    await page.getByRole("button", { name: "Check guidance classification" }).click();
    assert.match(await page.getByRole("status").innerText(), /post_job/);
    await page.getByLabel("Fictional international number").fill("+14165550123");
    await page.getByLabel("Fictional reason").fill("Question");
    await page.getByRole("button", { name: "Validate example" }).first().click();
    assert.match(await page.getByRole("alert").innerText(), /consent/i);
    await page.getByLabel("Caller explicitly consented to a callback").check();
    await page.getByRole("button", { name: "Validate example" }).first().click();
    assert.match(await page.getByRole("status").innerText(), /Nothing was saved or sent/);
    await page.getByLabel("Maximum call duration (seconds)").fill("60");
    await page.getByLabel("Combined rate (USD microdollars per minute)").fill("20000");
    await page.getByLabel("Monthly budget (USD microdollars)").fill("5000000");
    await page.getByRole("button", { name: "Calculate example" }).click();
    assert.match(await page.getByRole("status").innerText(), /\$0\.020000 USD/);
    assert.deepEqual(requests, []);
    console.log("Voice receptionist offline sandbox UI test passed.");
  } finally {
    await browser.close();
  }
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
