import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrivatePhotoThumbnail } from "../components/PrivatePhotoThumbnail";
import PhotoUpload from "../components/PhotoUpload";

const original = "/api/private-photo?pathname=homeowner-photos%2Fowner%2Fphoto.png";
const element = PrivatePhotoThumbnail({ src: original, alt: "AI concept" });
const html = renderToStaticMarkup(React.createElement(PrivatePhotoThumbnail, { src: original, alt: "AI concept" }));
assert.match(html, /variant=thumbnail/);
assert.match(html, /alt="AI concept"/);
const target = {
  src: `${original}&variant=thumbnail`,
  getAttribute() { return this.src; },
};
element.props.onError({ currentTarget: target });
assert.equal(target.src, original);
element.props.onError({ currentTarget: target });
assert.equal(target.src, original);
const external = PrivatePhotoThumbnail({ src: "https://example.com/image.jpg", alt: "Legacy" });
assert.equal(external.props.src, "https://example.com/image.jpg");
const previews = renderToStaticMarkup(React.createElement(PhotoUpload, {
  photos: [original, "https://example.com/image.jpg"],
  onPhotosChange: () => undefined,
  type: "leads",
}));
assert.match(previews, /variant=thumbnail/);
assert.match(previews, /https:\/\/example\.com\/image\.jpg/);
console.log("Saved project photo thumbnail and fallback tests passed");
