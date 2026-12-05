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
  React.createElement(HomepageJourneyCarousel),
);

for (const title of [
  "Take a Picture. Get an Instant Home Renovation Estimate.",
  "Post a Job From a Picture. Get Local Contractor Bids.",
  "Plan Your Renovation With QuoteXbert.",
  "See Your Renovation Before You Start.",
  "Browse Renovation Ideas and Get Inspired.",
  "Contractors: Find Local Renovation Jobs.",
]) {
  assert.ok(html.includes(title), `missing carousel heading: ${title}`);
}
assert.ok(
  html.indexOf("Post a Job From a Picture. Get Local Contractor Bids.") <
    html.indexOf("Take a Picture. Get an Instant Home Renovation Estimate."),
  "the carousel should lead with a feature that does not repeat the homepage introduction",
);

for (const [href, action] of [
  ["#estimator-tool", "Get an estimate"],
  ["/create-lead", "Post a job"],
  ["/guides", "Explore renovation guides"],
  ["/visualizer", "Try the visualizer"],
  ["/visualizer-library", "Browse renovation ideas"],
  ["/contractor/jobs", "Find local jobs"],
]) {
  assert.match(html, new RegExp(`<a\\s[^>]*href="${href}"[^>]*>${action}`));
}
assert.ok(!html.includes("Ask QuoteXbert AI"));
assert.ok(!html.includes("visualize-phone"));

assert.ok(!html.includes("/api/local-banner-review/"));
assert.ok(html.includes("Stock photo:"));

console.log("homepage carousel render checks passed");
