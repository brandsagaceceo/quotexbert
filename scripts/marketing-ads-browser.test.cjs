const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const test = require("node:test");
const esbuild = require("esbuild");
const postcss = require("postcss");
const tailwindcss = require("@tailwindcss/postcss");
const { chromium } = require("@playwright/test");

test("promotions appear between jobs and record viewable impressions without purchases", async () => {
  const entry = `
    import React, { useState } from "react";
    import { createRoot } from "react-dom/client";
    import JobDiscoveryViews from "./components/contractor/JobDiscoveryViews";
    const jobs = Array.from({length:8}, (_,index) => ({
      id:String(index), title:["Kitchen renovation","Bathroom update","Basement transformation","Deck project","Living room update","Flooring project","Renovation planning","Interior refresh"][index],
      category:"Renovation", budget:"$12,000 - $18,000", location:"Ottawa, Ontario",
      description:"A fictional renovation project for visual review.", photos:["/fixture.webp"], hasAccess:true
    }));
    const promotion = {frequency:7, context:{placement:"job_board",specialty:null}, ad:{
      id:"fictional-campaign", title:"Tools for your next renovation",
      description:"Explore a fictional guide to useful equipment for renovation projects.",
      imageUrl:"/fixture.webp", href:"/blog/fictional-tools-guide", label:"Sponsored", disclosure:"Sponsored content"
    }};
    function App() {
      const [mode,setMode] = useState("social");
      return <main className="min-h-screen bg-slate-50 p-4"><div className="mx-auto max-w-[600px]">
        <p className="mb-3 text-xs font-bold text-brand">FICTIONAL QA PREVIEW — NO REAL JOBS OR ADVERTISERS</p>
        <h1 className="mb-3 text-2xl font-bold text-brand">Available Jobs</h1>
        <button className="mb-4 rounded-full bg-brand px-4 py-2 text-white" onClick={()=>setMode(mode==="social"?"swipe":"social")}>Switch view</button>
        <JobDiscoveryViews jobs={jobs} mode={mode} promotion={promotion} onPursue={()=>{}}/>
      </div></main>;
    }
    createRoot(document.getElementById("root")).render(<App/>);
  `;
  const bundle = await esbuild.build({
    stdin: { contents: entry, resolveDir: process.cwd(), sourcefile: "ads-fixture.tsx", loader: "tsx" },
    bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' }, tsconfig: "tsconfig.json",
  });
  const cssPath = path.join(process.cwd(), "app", "globals.css");
  const css = await postcss([tailwindcss()]).process(await readFile(cssPath, "utf8"), { from: cssPath });
  const events = [];
  const server = http.createServer(async (req, res) => {
    if (req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="root"></div><script src="/bundle.js"></script>');
    } else if (req.url === "/bundle.js") {
      res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(bundle.outputFiles[0].contents);
    } else if (req.url === "/style.css") {
      res.writeHead(200, { "Content-Type": "text/css" }); res.end(css.css);
    } else if (req.url === "/fixture.webp") {
      res.writeHead(200, { "Content-Type": "image/webp" }); res.end(await readFile(path.join(process.cwd(), "public", "homepage", "contractor-flooring.webp")));
    } else if (req.url === "/api/marketing/events" && req.method === "POST") {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      events.push(JSON.parse(Buffer.concat(chunks).toString())); res.writeHead(204); res.end();
    } else if (req.url.startsWith("/blog/")) {
      res.writeHead(200, { "Content-Type": "text/html" }); res.end("Fictional guide");
    } else { res.writeHead(404); res.end(); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const ad = page.getByRole("complementary", { name: "Sponsored" });
    assert.equal(await page.locator("article").count(), 8);
    assert.equal(await ad.count(), 1);
    assert.equal(events.length, 0);
    await ad.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(1100);
    assert.equal(events.filter((event) => event.event === "impression").length, 0, "brief visibility must not count");
    await ad.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1400);
    assert.equal(events.filter((event) => event.event === "impression").length, 1);
    assert.equal(await ad.locator("a").getAttribute("href"), "/blog/fictional-tools-guide?qx_campaign=fictional-campaign&qx_placement=job_board");
    if (process.env.VISUAL_REVIEW_DIR) {
      await page.screenshot({ path: path.join(process.env.VISUAL_REVIEW_DIR, "job-ad-desktop.png") });
      await page.setViewportSize({ width: 390, height: 844 });
      await ad.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(process.env.VISUAL_REVIEW_DIR, "job-ad-mobile.png") });
    }
    await ad.locator("a").click();
    await page.waitForURL(/fictional-tools-guide/);
    await page.waitForTimeout(200);
    assert.equal(events.filter((event) => event.event === "click").length, 1);
    assert.ok(events.every((event) => ["impression", "click"].includes(event.event)));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.getByRole("button", { name: "Switch view" }).click();
    for (let index = 0; index < 7; index++) await page.getByRole("button", { name: "Skip", exact: true }).click();
    assert.equal(await page.getByRole("complementary", { name: "Sponsored" }).count(), 1);
    await page.getByRole("button", { name: "Continue to jobs" }).click();
    assert.equal(await page.getByText("Interior refresh", { exact: true }).count(), 1);
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
