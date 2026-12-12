import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import ts from "typescript";

declare global {
  interface Window {
    stats: { starts: number; aborts: number; speaks: number; cancels: number; sends: number };
    recognition: {
      onresult: (event: { resultIndex: number; results: Array<Array<{ transcript: string }> & { isFinal: boolean }> }) => void;
      onerror: (event: { error: string }) => void;
      onend: () => void;
    };
    utterance: { text: string };
  }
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
    const source = ts.transpileModule(
      readFileSync(join(process.cwd(), "components\\AssistantVoiceControls.tsx"), "utf8"),
      { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } },
    ).outputText;
    await page.addScriptTag({ content: `
      window.stats = { starts: 0, aborts: 0, speaks: 0, cancels: 0, sends: 0 };
      class MockRecognition {
        start() { window.stats.starts++; window.recognition = this; }
        abort() { window.stats.aborts++; }
      }
      window.SpeechRecognition = MockRecognition;
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
        speak(utterance) { window.stats.speaks++; window.utterance = utterance; },
        cancel() { window.stats.cancels++; }
      } });
      const module = { exports: {} };
      new Function("module", "exports", "require", "React", ${JSON.stringify(source)})(
        module, module.exports, (name) => {
          if (name === "react") return window.React;
          throw new Error("Unexpected import: " + name);
        }, window.React
      );
      function App() {
        const [text, setText] = React.useState("");
        const [open, setOpen] = React.useState(true);
        const [session, setSession] = React.useState(0);
        const [busy, setBusy] = React.useState(false);
        return React.createElement("div", null,
          React.createElement("input", { "aria-label": "Message", value: text, onChange: e => setText(e.target.value) }),
          React.createElement("button", { onClick: () => window.stats.sends++ }, "Send"),
          React.createElement("button", { onClick: () => setOpen(!open) }, "Toggle panel"),
          React.createElement("button", { onClick: () => setSession(session + 1) }, "Change session"),
          React.createElement("button", { onClick: () => setBusy(!busy) }, "Toggle busy"),
          open && React.createElement(module.exports.default, {
            key: session, input: text, onInputChange: setText, latestReply: "Private reply", disabled: busy
          })
        );
      }
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(App));
    ` });

    assert.match(await page.getByText(/browser.s speech provider/).innerText(), /processed/);
    assert.equal(await page.evaluate(() => window.stats.starts), 0);
    assert.equal(await page.evaluate(() => window.stats.speaks), 0);
    await page.getByRole("button", { name: "Start voice input" }).click();
    await page.evaluate(() => {
      const result = Object.assign([{ transcript: "Plan a kitchen" }], { isFinal: true });
      window.recognition.onresult({ resultIndex: 0, results: [result] });
    });
    assert.equal(await page.getByLabel("Message").inputValue(), "Plan a kitchen");
    assert.equal(await page.evaluate(() => window.stats.sends), 0);
    await page.getByRole("button", { name: "Stop voice input" }).click();
    await page.getByRole("button", { name: "Read latest reply" }).click();
    assert.equal(await page.evaluate(() => window.utterance.text), "Private reply");
    await page.getByRole("button", { name: "Toggle panel" }).click();
    assert.equal(await page.evaluate(() => window.stats.cancels), 1);
    await page.getByRole("button", { name: "Toggle panel" }).click();
    await page.getByRole("button", { name: "Start voice input" }).click();
    await page.getByRole("button", { name: "Change session" }).click();
    assert.equal(await page.evaluate(() => window.stats.aborts), 2);
    await page.getByRole("button", { name: "Start voice input" }).click();
    await page.evaluate(() => window.recognition.onerror({ error: "not-allowed" }));
    assert.match(await page.getByRole("alert").innerText(), /permission/i);
    await page.getByRole("button", { name: "Start voice input" }).click();
    await page.getByRole("button", { name: "Toggle busy" }).click();
    assert.equal(await page.evaluate(() => window.stats.aborts), 3);
    await page.getByRole("button", { name: "Toggle busy" }).click();
    await page.getByLabel("Message").fill("x".repeat(1200));
    await page.getByRole("button", { name: "Start voice input" }).click();
    await page.evaluate(() => {
      const result = Object.assign([{ transcript: "overflow" }], { isFinal: true });
      window.recognition.onresult({ resultIndex: 0, results: [result] });
    });
    assert.match(await page.getByRole("alert").innerText(), /message limit/i);
    assert.equal((await page.getByLabel("Message").inputValue()).length, 1200);
    await page.getByRole("button", { name: "Stop voice input" }).click();
    await page.evaluate(() => {
      Reflect.deleteProperty(window, "SpeechRecognition");
      Reflect.deleteProperty(window, "webkitSpeechRecognition");
    });
    await page.getByRole("button", { name: "Start voice input" }).click();
    assert.match(await page.getByRole("alert").innerText(), /not supported/i);
    assert.deepEqual(requests, []);
    console.log("Assistant voice controls test passed.");
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
