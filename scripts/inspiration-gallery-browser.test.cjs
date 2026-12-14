const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const test = require("node:test");
const esbuild = require("esbuild");
const postcss = require("postcss");
const tailwindcss = require("@tailwindcss/postcss");
const { chromium } = require("@playwright/test");

test("feed gestures, gallery comparison and saved collections work together", async () => {
  const mocks = {
    "next/link": 'import React from "react"; export default function Link({children,...props}) { return <a {...props}>{children}</a>; }',
    "next/navigation": 'export function useRouter() { return {push:(url)=>window.navigationRequests.push(url)}; }',
    "@clerk/nextjs": 'export function useAuth() { return {isLoaded:true,isSignedIn:true,userId:"fixture"}; }',
    "@/components/PhotoWithFallback": 'import React from "react"; export function PhotoWithFallback({src,alt,className}) { return <img src={src} alt={alt} className={className} style={{position:"absolute",width:"100%",height:"100%",inset:0}} />; }',
    "@/components/GoogleAnalytics": "export function trackEvent() {}",
    "@/components/marketing/MarketingAdCard": "export function useMarketingAd(){return null}; export default function MarketingAdCard(){return null}",
  };
  const plugin = { name: "fixtures", setup(builder) {
    builder.onResolve({ filter: /^(next\/link|next\/navigation|@clerk\/nextjs|@\/components\/PhotoWithFallback|@\/components\/GoogleAnalytics|@\/components\/marketing\/MarketingAdCard)$/ }, (args) => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({ contents: mocks[args.path], loader: "tsx", resolveDir: process.cwd() }));
  } };
  const entry = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import InspirationFeed from "./components/InspirationFeed";
    window.navigationRequests=[]; window.requests=[]; let liked=false;
    let collections=[{id:"collection-1",name:"Kitchen ideas",_count:{items:0}}];
    const post={id:"post",slug:"renovation",title:"Fictional renovation",caption:"A fictional room update.",category:"kitchen",contentType:"before_after",
      imageAlt:"A renovated room",imageUrl:"/photo-1.webp?variant=feed",images:["/photo-1.webp?variant=feed","/photo-2.webp?variant=feed&image=two"],
      aiGenerated:false,beforeAfter:true,comparisonAvailable:true,relatedBlogSlug:null,publishedAt:"2026-01-01T00:00:00Z",
      creator:{id:"creator",name:"QA creator",profileUrl:"/feed/creators/creator",verified:false},
      products:[],likeCount:0,commentCount:0,comments:[],liked:false,saved:true,followingCreator:false};
    window.fetch=async (url,init={})=>{
      window.requests.push({url,method:init.method||"GET",body:init.body});
      if(url.startsWith("/api/inspiration/posts?")) return Response.json({posts:[{...post,liked,likeCount:liked?1:0}],nextCursor:null});
      if(url==="/api/inspiration/collections"&&!init.method) return Response.json({available:true,collections});
      if(url==="/api/inspiration/collections") { const body=JSON.parse(init.body); if(body.action==="create") collections=[...collections,{id:"new",name:body.name,_count:{items:0}}]; return Response.json({success:true}); }
      if(url.includes("/actions")) { const body=JSON.parse(init.body); if(body.action==="like") liked=body.active; return Response.json({active:body.active,count:liked?1:0}); }
      return Response.json({error:"Unexpected fixture request"},{status:404});
    };
    createRoot(document.getElementById("root")).render(<><p className="bg-brand p-2 text-center text-xs text-white">FICTIONAL QA FIXTURE</p><InspirationFeed/></>);
  `;
  const bundle = await esbuild.build({ stdin: { contents: entry, resolveDir: process.cwd(), sourcefile: "feed-fixture.tsx", loader: "tsx" }, bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_MARKETING_ADS_ENABLED": '"false"' }, tsconfig: "tsconfig.json", plugins: [plugin] });
  const cssPath = path.join(process.cwd(), "app", "globals.css");
  const css = await postcss([tailwindcss()]).process(await readFile(cssPath, "utf8"), { from: cssPath });
  const server = http.createServer(async (req, res) => {
    if (req.url === "/") { res.writeHead(200, { "Content-Type": "text/html" }); res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="root"></div><script src="/bundle.js"></script>'); }
    else if (req.url === "/bundle.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(bundle.outputFiles[0].contents); }
    else if (req.url === "/style.css") { res.writeHead(200, { "Content-Type": "text/css" }); res.end(css.css); }
    else if (req.url.startsWith("/photo-")) { res.writeHead(200, { "Content-Type": "image/webp" }); res.end(await readFile(path.join(process.cwd(), "public", "homepage", req.url.startsWith("/photo-1") ? "finished-kitchen.webp" : "finished-living-room.webp"))); }
    else { res.writeHead(404); res.end(); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const photo = page.getByRole("link", { name: "Open Fictional renovation" });
    await photo.waitFor();
    await photo.dblclick();
    await page.waitForFunction(() => window.requests.some((request) => request.method === "POST" && JSON.parse(request.body).action === "like"));
    assert.equal(await page.getByRole("button", { name: "Unlike post" }).count(), 1);
    await photo.evaluate((element) => {
      for (const [type, x] of [["touchstart", 280], ["touchend", 110]]) {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, type === "touchstart" ? "touches" : "changedTouches", { value: [{ clientX: x, clientY: 100 }] });
        element.dispatchEvent(event);
      }
    });
    assert.equal(await page.getByText("2 / 2").count(), 1);
    await page.getByRole("button", { name: "Enlarge photo: A renovated room, photo 2" }).click();
    assert.equal(await page.getByRole("dialog").locator("img").getAttribute("src"), "/photo-2.webp?image=two");
    await page.getByRole("dialog").getByRole("button", { name: "Close photo viewer" }).click();
    await page.getByRole("button", { name: "Previous photo" }).click();
    assert.equal(await page.getByText("1 / 2").count(), 1);
    await page.getByRole("button", { name: "Compare before & after" }).click();
    const slider = page.getByRole("slider", { name: "Before and after comparison" });
    await slider.focus(); await slider.press("Home");
    assert.equal(await slider.inputValue(), "0");
    await page.getByRole("button", { name: "View photos" }).click();
    await page.getByRole("button", { name: "Enlarge photo: A renovated room" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator(".touch-none").evaluate((element) => {
      for (const [type, positions] of [["touchstart", [100, 200]], ["touchmove", [100, 300]]]) {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, "touches", { value: positions.map((x) => ({ clientX: x, clientY: 100 })) });
        element.dispatchEvent(event);
      }
    });
    assert.equal(await dialog.getByText("200%").count(), 1);
    await dialog.getByRole("button", { name: "Close photo viewer" }).click();
    await page.getByRole("button", { name: "Following", exact: true }).click();
    await page.waitForFunction(() => window.requests.some((request) => request.url.includes("following=1")));
    await page.getByRole("link", { name: "Open Fictional renovation" }).waitFor();
    const followingLoads = await page.evaluate(() => window.requests.filter((request) => request.url.includes("following=1")).length);
    await page.evaluate(() => { document.documentElement.style.scrollBehavior = "auto"; window.scrollTo(0, 0); });
    await page.waitForFunction(() => window.scrollY === 0);
    await page.evaluate(() => {
      for (const [type, y] of [["touchstart", 10], ["touchmove", 110], ["touchend", 110]]) {
        const event = new Event(type, { bubbles: true });
        Object.defineProperty(event, type === "touchend" ? "changedTouches" : "touches", { value: [{ clientX: 100, clientY: y }] });
        window.dispatchEvent(event);
      }
    });
    await page.waitForFunction((count) => window.requests.filter((request) => request.url.includes("following=1")).length > count, followingLoads);
    await page.getByRole("button", { name: "Saved", exact: true }).click();
    await page.getByLabel("New collection name").fill("Bathroom plans");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("combobox", { name: "Saved collections" }).selectOption("new");
    await page.waitForFunction(() => window.requests.some((request) => request.url.includes("collection=new")));
    assert.equal(await page.getByRole("button", { name: "Remove from collection" }).count(), 1);
    assert.equal((await page.evaluate(() => window.navigationRequests)).length, 0);
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
