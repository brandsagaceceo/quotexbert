import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

Object.assign(globalThis, { React });

require.extensions[".webp"] = (module, filename) => {
  module.exports = {
    src: `/homepage/${filename.split(/[\\/]/).pop()}`,
    width: 1200,
    height: 800,
    blurDataURL: "data:image/webp;base64,",
  };
};

const HomepageJourneyCarousel = require("../components/HomepageJourneyCarousel").default;
const html = renderToStaticMarkup(
  React.createElement(HomepageJourneyCarousel, { onOpenAssistant: () => {} }),
);

for (const title of [
  "Take a picture. Get an instant quote.",
  "Post a job. Get local quotes.",
  "Get help with your renovation.",
  "See it before you build it.",
  "Your dream home starts here.",
  "More jobs. More opportunities.",
]) {
  assert.ok(html.includes(title), `missing carousel heading: ${title}`);
}

for (const [href, action] of [
  ["#estimator-tool", "Get an estimate"],
  ["/create-lead", "Post a job"],
  ["/visualizer", "Visualize your space"],
  ["/feed", "Get inspired"],
  ["/contractor/jobs", "Find local jobs"],
]) {
  assert.match(html, new RegExp(`<a\\s[^>]*href="${href}"[^>]*>${action}`));
}
assert.match(html, /<button\s[^>]*>Ask QuoteXbert AI/);
assert.ok(!html.includes("visualize-phone"));

if (process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_QX_BANNER_REVIEW === "1") {
  assert.ok(html.includes("/api/local-banner-review/estimate.webp"));
  assert.ok(html.includes("/api/local-banner-review/estimate-mobile.webp"));
  assert.ok(html.includes("Private image review"));
} else {
  assert.ok(!html.includes("/api/local-banner-review/"));
  assert.ok(html.includes("Stock photo:"));
}

console.log("homepage carousel render checks passed");
