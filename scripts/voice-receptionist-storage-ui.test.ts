import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import ts from "typescript";

declare global {
  interface Window {
    __voiceRequests: { url: string; method: string; body: string | null }[];
  }
}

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
    const network: string[] = [];
    page.on("request", (request) => network.push(request.url()));
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    await page.addScriptTag({ content: `
      window.__voiceRequests = [];
      let settings = null;
      let calls = [{
        id: "c12345678901234567890123", role: "homeowner",
        startedAt: "2026-12-01T10:00:00Z", endedAt: "2026-12-01T10:01:00Z",
        estimatedCostUsdMicros: 20000, summary: "Fictional renovation",
        callbackNumber: null, callbackReason: null, humanFollowUpRequested: true,
        expiresAt: "2026-12-31T10:00:00Z"
      }];
      window.fetch = async (url, options = {}) => {
        const method = options.method || "GET";
        window.__voiceRequests.push({ url, method, body: options.body || null });
        if (method === "PUT") {
          settings = { ...JSON.parse(options.body), enabled: false, id: "default",
            createdAt: "2026-12-01", updatedAt: "2026-12-01" };
          return new Response(JSON.stringify({ settings }), { status: 200 });
        }
        if (method === "DELETE") {
          calls = [];
          return new Response(JSON.stringify({ deleted: 1 }), { status: 200 });
        }
        if (url.endsWith("/settings")) return new Response(JSON.stringify({ settings }), { status: 200 });
        return new Response(JSON.stringify({
          calls, totals: { _sum: { estimatedCostUsdMicros: calls.length ? 20000 : null },
            _count: { _all: calls.length, estimatedCostUsdMicros: calls.length } },
          budget: { heldUsdMicros: 30000, remainingUsdMicros: 4970000, unresolvedCount: 1, exceededCount: 1 }
        }), { status: 200 });
      };
      const modules = {};
      function load(name, source) {
        const module = { exports: {} };
        new Function("module", "exports", "require", "React", source)(
          module, module.exports, (dependency) => {
            if (dependency === "react") return window.React;
            if (modules[dependency]) return modules[dependency];
            throw new Error("Unexpected import: " + dependency);
          }, window.React
        );
        modules[name] = module.exports;
      }
      load("@/lib/voice-receptionist/admin-settings", ${JSON.stringify(compile("lib\\voice-receptionist\\admin-settings.ts"))});
      load("controls", ${JSON.stringify(compile("app\\admin\\voice-receptionist\\storage-settings.tsx"))});
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(modules.controls.default));
    ` });

    await page.getByText("Save preview settings before loading call history.").waitFor();
    assert.equal((await page.evaluate(() => window.__voiceRequests)).some((entry) => entry.url.endsWith("/calls")), false);
    await page.getByRole("button", { name: "Save preview settings" }).click();
    assert.match(await page.getByRole("alert").innerText(), /Enter all settings/);
    await page.getByLabel("Business information").fill("QuoteXbert");
    await page.getByLabel("Greeting", { exact: true }).fill("Welcome");
    await page.getByLabel("Privacy and consent notice").fill("Please consent.");
    await page.getByLabel("Maximum call duration (seconds)").fill("300");
    await page.getByLabel("Monthly budget (USD microdollars)").fill("5000000");
    await page.getByLabel("Estimated combined rate (USD microdollars per minute)").fill("20000");
    await page.getByLabel("Retention period (days)").fill("30");
    await page.getByRole("button", { name: "Save preview settings" }).click();
    assert.match(await page.getByRole("status").innerText(), /Calls remain disabled/);
    await page.getByText("Fictional renovation", { exact: false }).waitFor();
    assert.match(await page.getByText(/This UTC month/).innerText(), /\$0\.020000 USD estimated/);
    assert.match(await page.getByText(/Preview reservation ledger/).innerText(), /1 unresolved/);
    assert.match(await page.getByText(/reservation.s. exceeded/).innerText(), /1/);
    const requests = await page.evaluate(() => window.__voiceRequests);
    const put = requests.find((entry) => entry.method === "PUT");
    assert.ok(put?.body);
    assert.equal(JSON.parse(put.body).retentionDays, 30);
    assert.equal("enabled" in JSON.parse(put.body), false);
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Delete record" }).click();
    assert.match(await page.getByRole("status").innerText(), /Deleted 1/);
    assert.equal(await page.getByText("No unexpired records.").count(), 1);
    assert.deepEqual(network, []);
    console.log("Voice receptionist preview administration UI test passed.");
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
