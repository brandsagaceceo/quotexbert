import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PhotoWithFallback } from "../components/PhotoWithFallback";

const missing = renderToStaticMarkup(
  React.createElement(PhotoWithFallback, {
    src: null,
    alt: "Renovation",
    sizes: "100vw",
    className: "object-cover",
  }),
);
assert.match(missing, /Photo unavailable/);
assert.match(missing, /Renovation unavailable/);

const loading = renderToStaticMarkup(
  React.createElement(PhotoWithFallback, {
    src: "/test-photo.jpg",
    alt: "Renovation",
    sizes: "50vw",
    className: "object-cover",
  }),
);
assert.match(loading, /Loading photo/);
assert.match(loading, /sizes="50vw"/);

const responsive = renderToStaticMarkup(
  React.createElement(PhotoWithFallback, {
    src: "/feed?variant=feed",
    alt: "Renovation",
    sizes: "100vw",
    className: "object-cover",
    unoptimized: true,
    sourceSet: "/feed?variant=feed-small 1x, /feed?variant=feed 2x",
  }),
);
assert.match(responsive, /<source[^>]+srcSet="[^"]+1x[^"]+2x"/);
console.log("Photo placeholder and responsive sizing checks passed");
