const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const test = require("node:test");
const esbuild = require("esbuild");
const postcss = require("postcss");
const tailwindcss = require("@tailwindcss/postcss");
const { chromium } = require("@playwright/test");

test("job discovery preserves locked privacy and only requests review", async () => {
  const entry = `
    import React, { useState } from "react";
    import { createRoot } from "react-dom/client";
    import JobDiscoveryViews from "./components/contractor/JobDiscoveryViews";
    const jobs = [
      {id:"kitchen", title:"Kitchen renovation", category:"Kitchen", budget:"$18,000 - $25,000", location:"Ottawa, Ontario", description:"Replace cabinets, counters and lighting in an existing kitchen.", photos:["/images/kitchen.webp", "/images/living.webp"], hasAccess:true},
      {id:"locked", title:"PRIVATE TITLE", category:"Bathroom", budget:"PRIVATE BUDGET", location:"Your area", description:"PRIVATE SCOPE", photos:["/images/private.webp"], hasAccess:false},
      {id:"living", title:"Living room transformation", category:"Interior", budget:"$12,000 - $18,000", location:"Toronto, Ontario", description:"Refresh the flooring and finish a comfortable family living room.", photos:["/images/living.webp"], hasAccess:true},
      {id:"floor", title:"New flooring installation", category:"Flooring", budget:"$7,000 - $10,000", location:"Hamilton, Ontario", description:"Install durable new flooring throughout the main level.", photos:["/images/flooring.webp"], hasAccess:true},
      {id:"consult", title:"Renovation planning", category:"General renovation", budget:"$20,000 - $30,000", location:"Kingston, Ontario", description:"Coordinate and plan a whole-home improvement project.", photos:["/images/planning.webp"], hasAccess:true},
      {id:"project", title:"Home improvement project", category:"General renovation", budget:"$8,000 - $12,000", location:"London, Ontario", description:"Update and improve a family home.", photos:["/images/project.webp"], hasAccess:true},
    ];
    function App() {
      const [mode, setMode] = useState("social");
      const [reviewed, setReviewed] = useState("");
      return <main className="min-h-screen bg-slate-50 p-4">
        <div className="mx-auto max-w-[600px]">
          <p className="mb-2 text-xs font-bold text-brand">FICTIONAL QA PREVIEW — NOT REAL JOBS</p>
          <h1 className="text-2xl font-bold text-brand">Available Jobs</h1>
          <p className="mb-4 text-sm text-slate-600">Explore renovation opportunities in your area</p>
          <div className="mb-4 flex gap-2">
            <button className="rounded-full bg-brand px-4 py-2 text-white" onClick={() => setMode("social")}>Social Feed</button>
            <button className="rounded-full border bg-white px-4 py-2" onClick={() => setMode("swipe")}>Swipe Mode</button>
          </div>
          <output aria-label="Review request">{reviewed}</output>
          <JobDiscoveryViews jobs={jobs} mode={mode} onPursue={setReviewed}/>
        </div>
      </main>;
    }
    createRoot(document.getElementById("root")).render(<App/>);
  `;
  const bundle = await esbuild.build({
    stdin: { contents: entry, resolveDir: process.cwd(), sourcefile: "job-review.tsx", loader: "tsx" },
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    tsconfig: path.join(process.cwd(), "tsconfig.json"),
  });
  const globalCss = path.join(process.cwd(), "app", "globals.css");
  const css = await postcss([tailwindcss()])
    .process(await readFile(globalCss, "utf8"), { from: globalCss });
  const imagePaths = {
    "/images/kitchen.webp": "finished-kitchen.webp",
    "/images/living.webp": "finished-living-room.webp",
    "/images/flooring.webp": "contractor-flooring.webp",
    "/images/planning.webp": "renovation-planning.webp",
    "/images/project.webp": "project-consultation.webp",
  };
  const requests = [];
  const server = http.createServer(async (req, res) => {
    requests.push(`${req.method} ${req.url}`);
    try {
      if (req.url === "/") {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="root"></div><script src="/bundle.js"></script>');
      } else if (req.url === "/bundle.js") {
        res.writeHead(200, { "Content-Type": "text/javascript" });
        res.end(bundle.outputFiles[0].contents);
      } else if (req.url === "/style.css") {
        res.writeHead(200, { "Content-Type": "text/css" });
        res.end(css.css);
      } else if (imagePaths[req.url]) {
        res.writeHead(200, { "Content-Type": "image/webp" });
        res.end(await readFile(path.join(process.cwd(), "public", "homepage", imagePaths[req.url])));
      } else {
        res.writeHead(404);
        res.end();
      }
    } catch (error) {
      res.writeHead(500);
      res.end(String(error));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.getByText("Kitchen renovation", { exact: true }).waitFor();
    assert.equal(await page.locator("article").count(), 6);
    assert.equal(await page.getByText(/PRIVATE (TITLE|BUDGET|SCOPE)/).count(), 0);
    assert.ok(!requests.some((request) => request.includes("/images/private.webp")));
    await page.getByRole("button", { name: "Next photo" }).first().click();
    assert.equal(await page.getByText("2 / 2").count(), 1);
    await page.getByRole("button", { name: "Previous photo" }).first().click();
    if (process.env.VISUAL_REVIEW_DIR) {
      await page.locator("img").evaluateAll((images) => Promise.all(images.map((image) => {
        image.loading = "eager";
        return image.decode();
      })));
      await page.screenshot({ path: path.join(process.env.VISUAL_REVIEW_DIR, "job-social-desktop.png"), fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: path.join(process.env.VISUAL_REVIEW_DIR, "job-social-mobile.png"), fullPage: true });
    }
    await page.getByRole("button", { name: "Swipe Mode" }).click();
    assert.equal(await page.locator("article").count(), 1);
    if (process.env.VISUAL_REVIEW_DIR) {
      await page.screenshot({ path: path.join(process.env.VISUAL_REVIEW_DIR, "job-swipe-mobile.png"), fullPage: true });
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.screenshot({ path: path.join(process.env.VISUAL_REVIEW_DIR, "job-swipe-desktop.png"), fullPage: true });
    }
    const swipe = async (selector, startX, endX) => {
      await page.locator(selector).first().evaluate((element, [start, end]) => {
        for (const [type, x] of [["touchstart", start], ["touchend", end]]) {
          const event = new Event(type, { bubbles: true, cancelable: true });
          Object.defineProperty(event, type === "touchstart" ? "touches" : "changedTouches", {
            value: [{ clientX: x, clientY: 100 }],
          });
          element.dispatchEvent(event);
        }
      }, [startX, endX]);
    };
    await swipe("[data-job-photo-gallery]", 250, 100);
    assert.equal(await page.getByText("2 / 2").count(), 1, "photo swipes navigate without pursuing");
    assert.equal(await page.getByLabel("Review request").textContent(), "");
    await page.getByRole("button", { name: "Skip", exact: true }).click();
    assert.equal(await page.getByText("New Bathroom job available").count(), 1);
    assert.equal(await page.getByText(/PRIVATE (TITLE|BUDGET|SCOPE)/).count(), 0);
    await swipe("article header", 100, 260);
    assert.equal(await page.getByLabel("Review request").textContent(), "locked");
    await page.getByRole("button", { name: "Skip", exact: true }).click();
    assert.equal(await page.getByText("Living room transformation", { exact: true }).count(), 1);
    await swipe("article header", 260, 100);
    assert.equal(await page.getByText("New flooring installation", { exact: true }).count(), 1);
    assert.ok(requests.every((request) => request.startsWith("GET ")), "browsing must not send purchases or quotes");
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
