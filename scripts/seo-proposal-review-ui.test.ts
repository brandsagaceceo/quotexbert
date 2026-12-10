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
    const page = await browser.newPage();
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
    await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
    const source = readFileSync(join(process.cwd(), "components", "admin", "SeoProposalReview.tsx"), "utf8");
    const compiled = ts.transpileModule(source, {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS },
    }).outputText;
    await page.addScriptTag({
      content: `
        window.actions = [];
        window.proposals = [{
          id: "proposal", updatedAt: "2026-12-10T11:00:00.000Z",
          baseUpdatedAt: "2026-12-10T10:00:00.000Z", reason: "Inspiration bundle update",
          proposedData: { content: "Proposed guide text" },
          article: { title: "Kitchen guide", status: "published",
            updatedAt: "2026-12-10T10:00:00.000Z", content: "Current guide text" }
        }, {
          id: "stale", updatedAt: "2026-12-10T11:00:00.000Z",
          baseUpdatedAt: "2026-12-10T09:00:00.000Z", reason: null,
          proposedData: { content: "Old update" },
          article: { title: "Stale guide", status: "published",
            updatedAt: "2026-12-10T10:00:00.000Z", content: "Changed content" }
        }];
        window.confirm = () => true;
        window.fetch = async (_url, options) => {
          if (options?.method === "POST") {
            window.actions.push(JSON.parse(options.body));
            window.proposals = [];
            return { ok: true, json: async () => ({ success: true }) };
          }
          return { ok: true, json: async () => ({ proposals: window.proposals }) };
        };
        const exports = {};
        const require = (name) => {
          if (name === "react") return window.React;
          throw new Error("Unexpected import: " + name);
        };
        ${compiled}
        ReactDOM.createRoot(document.getElementById("root")).render(
          React.createElement(exports.SeoProposalReview, { onChanged: async () => {} })
        );
      `,
    });
    const article = page.locator("article").filter({ hasText: "Kitchen guide" });
    await article.waitFor();
    const approve = article.getByRole("button", { name: "Approve and update published article" });
    assert.equal(await approve.isDisabled(), true);
    await article.getByText("Compare current and proposed content").click();
    assert.equal(await article.getByText(/Current guide text/).count(), 1);
    assert.equal(await article.getByText(/Proposed guide text/).count(), 1);
    await article.getByRole("checkbox").check();
    assert.equal(await approve.isEnabled(), true);
    const stale = page.locator("article").filter({ hasText: "Stale guide" });
    await stale.getByRole("checkbox").check();
    assert.equal(await stale.getByRole("button", { name: "Approve and update published article" }).isDisabled(), true);
    assert.equal(await page.evaluate(() => (window as unknown as { actions: unknown[] }).actions.length), 0);
    await approve.click();
    await page.getByText("The published article was updated.").waitFor();
    assert.deepEqual(await page.evaluate(() => (window as unknown as { actions: unknown[] }).actions), [{
      id: "proposal", updatedAt: "2026-12-10T11:00:00.000Z", action: "approve",
      reviewedData: { content: "Proposed guide text" },
    }]);
    console.log("SEO proposal review UI checks passed.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
