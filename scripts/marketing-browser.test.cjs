const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const test = require("node:test");
const esbuild = require("esbuild");
const postcss = require("postcss");
const tailwindcss = require("@tailwindcss/postcss");
const { chromium } = require("@playwright/test");

test("marketing form saves an inquiry without publishing or sending messages", async () => {
  const mocks = {
    "next/link":
      'import React from "react"; export default function Link({children,...props}) { return <a {...props}>{children}</a>; }',
    "@/lib/hooks/useAuth":
      'export function useAuth() { return {isSignedIn:true, authLoading:false, authUser:{id:"qa-user"}}; }',
    "@/lib/marketing/inquiries":
      "export const marketingIntakeEnabled=()=>true; export const marketingImageUploadsEnabled=()=>true; export const marketingRecordsAvailable=()=>true;",
    "@/lib/marketing/campaigns":
      "export const marketingCampaignRecordsAvailable=()=>false;",
    "@/lib/browser-photo-optimization":
      "export async function optimizeBrowserPhoto(file) { return file; }",
  };
  const plugin = {
    name: "fixture",
    setup(builder) {
      builder.onResolve(
        {
          filter:
            /^(next\/link|@\/lib\/hooks\/useAuth|@\/lib\/marketing\/inquiries|@\/lib\/marketing\/campaigns|@\/lib\/browser-photo-optimization)$/,
        },
        (args) => ({ path: args.path, namespace: "fixture" }),
      );
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
        contents: mocks[args.path],
        loader: "tsx",
        resolveDir: process.cwd(),
      }));
    },
  };
  const entry = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import AdvertisePage from "./app/advertise/page";
    window.fixtureRequests = [];
    window.fetch = async (url, init={}) => {
      window.fixtureRequests.push({url, method:init.method || "GET", body:init.body});
      if (!init.method) return Response.json({inquiries:[]});
      if (url.endsWith("/images")) return Response.json({image:{id:"img-1",kind:"logo",reviewStatus:"pending"}},{status:201});
      return Response.json({inquiry:{id:"inquiry-1",status:"submitted"}},{status:201});
    };
    createRoot(document.getElementById("root")).render(<><p className="bg-brand p-2 text-center text-sm font-bold text-white">FICTIONAL QA PREVIEW — NO REAL SUBMISSION</p><AdvertisePage/></>);
  `;
  const bundle = await esbuild.build({
    stdin: {
      contents: entry,
      resolveDir: process.cwd(),
      sourcefile: "marketing-fixture.tsx",
      loader: "tsx",
    },
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    tsconfig: "tsconfig.json",
    plugins: [plugin],
  });
  const globalCss = path.join(process.cwd(), "app", "globals.css");
  const css = await postcss([tailwindcss()]).process(
    await readFile(globalCss, "utf8"),
    { from: globalCss },
  );
  const server = http.createServer((req, res) => {
    if (req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(
        '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="root"></div><script src="/bundle.js"></script>',
      );
    } else if (req.url === "/style.css") {
      res.writeHead(200, { "Content-Type": "text/css" });
      res.end(css.css);
    } else if (req.url === "/bundle.js") {
      res.writeHead(200, { "Content-Type": "text/javascript" });
      res.end(bundle.outputFiles[0].contents);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath:
        process.env.CHROME_PATH ||
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    });
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.getByLabel("Company name").fill("Fictional Tool Co.");
    await page.getByLabel("Contact name").fill("QA Reviewer");
    await page.getByLabel("Contact email").fill("qa@example.test");
    await page.getByLabel("Business category").selectOption("supplier");
    await page.getByLabel("Service area").fill("Ottawa");
    await page.getByLabel("Preferred budget").fill("To be discussed");
    await page.getByLabel("Desired audience").selectOption("contractors");
    await page.getByLabel("Job Board", { exact: true }).check();
    await page
      .getByLabel("Campaign interests and request")
      .fill("A fictional campaign for renovation tools.");
    await page.getByText("I confirm this inquiry").check();
    await page.getByRole("button", { name: "Submit inquiry" }).click();
    await page.getByRole("status").waitFor();
    assert.match(
      await page.getByRole("status").textContent(),
      /saved for manual review/,
    );
    assert.equal(
      await page
        .getByText("Fictional Tool Co. — submitted", { exact: false })
        .count(),
      1,
    );
    const requests = await page.evaluate(() => window.fixtureRequests);
    const submitted = JSON.parse(
      requests.find((request) => request.method === "POST").body,
    );
    assert.equal(submitted.nonCompetingConfirmed, true);
    assert.deepEqual(submitted.placements, ["job_board"]);
    assert.ok(
      requests.every((request) => request.url === "/api/marketing/inquiries"),
    );
    await page.getByLabel("Image", { exact: true }).setInputFiles({
      name: "fictional-logo.png",
      mimeType: "image/png",
      buffer: Buffer.from("fictional image"),
    });
    await page
      .getByRole("checkbox", { name: /permission for QuoteXbert/ })
      .check();
    await page.getByRole("button", { name: "Upload image for review" }).click();
    await page.getByText("logo image (pending)").waitFor();
    const allRequests = await page.evaluate(() =>
      window.fixtureRequests.map(({ url, method }) => ({ url, method })),
    );
    assert.ok(
      allRequests.some(
        (request) =>
          request.url === "/api/marketing/inquiries/inquiry-1/images" &&
          request.method === "POST",
      ),
    );
    if (process.env.VISUAL_REVIEW_DIR) {
      await page.screenshot({
        path: path.join(process.env.VISUAL_REVIEW_DIR, "marketing-desktop.png"),
        fullPage: true,
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({
        path: path.join(process.env.VISUAL_REVIEW_DIR, "marketing-mobile.png"),
        fullPage: true,
      });
    }
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
