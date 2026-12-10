import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import sharp from "sharp";
import ts from "typescript";

async function main() {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : {}),
  });
  try {
    const compile = (path: string) => ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const helper = compile(join(process.cwd(), "lib", "private-photo-path.ts"));
    const component = compile(join(process.cwd(), "components", "PrivatePhotoThumbnail.tsx"));
    const image = await sharp({ create: { width: 10, height: 10, channels: 3, background: "red" } }).png().toBuffer();

    for (const [density, expectedVariant, failVariant] of [[1, "thumbnail", false], [2, "medium", true]] as const) {
      const context = await browser.newContext({ viewport: { width: 400, height: 700 }, deviceScaleFactor: density });
      try {
        const page = await context.newPage();
        page.on("pageerror", (error) => console.error(error));
        const requests: string[] = [];
        await page.route("https://example.test/**", async (route) => {
          const url = new URL(route.request().url());
          if (url.pathname === "/api/private-photo") {
            const variant = url.searchParams.get("variant") ?? "original";
            requests.push(variant);
            if (variant === expectedVariant && failVariant) {
              await route.fulfill({ status: 500, body: "unavailable" });
            } else {
              await route.fulfill({ contentType: "image/png", body: image });
            }
          } else {
            await route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' });
          }
        });
        await page.goto("https://example.test/");
        await page.addScriptTag({ path: join(dirname(require.resolve("react")), "umd", "react.development.js") });
        await page.addScriptTag({ path: join(dirname(require.resolve("react-dom")), "umd", "react-dom.development.js") });
        await page.addScriptTag({
          content: `
            const helperExports = {};
            { const exports = helperExports; ${helper} }
            const exports = {};
            const require = (name) => {
              if (name === "react") return { default: window.React };
              if (name === "@/lib/private-photo-path") return helperExports;
              throw new Error("Unexpected import: " + name);
            };
            ${component}
            ReactDOM.createRoot(document.getElementById("root")).render(
              React.createElement(exports.PrivatePhotoThumbnail, {
                src: "/api/private-photo?pathname=homeowner-photos%2Fowner%2Fphoto.png",
                alt: "Private photo", sizes: "100vw"
              })
            );
          `,
        });
        const photo = page.getByAltText("Private photo");
        await photo.waitFor({ state: "attached" });
        await page.waitForFunction(
          (expectOriginal) => {
            const img = document.querySelector("img");
            return Boolean(img?.complete && img.naturalWidth &&
              (!expectOriginal || !img.getAttribute("srcset")));
          },
          failVariant,
        );
        assert.ok(requests.includes(expectedVariant), `Expected ${expectedVariant}, received ${requests.join(", ")}`);
        if (failVariant) assert.ok(requests.includes("original"));
        else assert.equal(requests.includes("original"), false);
      } finally {
        await context.close();
      }
    }
    console.log("Responsive private-photo browser checks passed.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
