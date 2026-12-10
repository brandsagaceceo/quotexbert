import assert from "node:assert/strict";
import sharp from "sharp";
import {
  buildSeoImageMarkdown,
  uploadSeoContentImage,
} from "../lib/seo/content-images";
import { isApprovedSeoImageUrl } from "../lib/seo/content-image-url";

async function main() {
  assert.equal(
    isApprovedSeoImageUrl(
      "https://store.public.blob.vercel-storage.com/seo-content/image.webp",
    ),
    true,
  );
  assert.equal(isApprovedSeoImageUrl("https://example.com/image.webp"), false);
  assert.equal(
    buildSeoImageMarkdown(
      "https://store.public.blob.vercel-storage.com/seo-content/image.webp",
      "Accessible kitchen renovation",
      "QuoteXbert-owned image",
    ),
    "![Accessible kitchen renovation](https://store.public.blob.vercel-storage.com/seo-content/image.webp)\n\n*Image credit: QuoteXbert-owned image*",
  );
  assert.throws(() =>
    buildSeoImageMarkdown(
      "https://example.com/image.webp",
      "Kitchen",
      "QuoteXbert",
    ),
  );

  const uploads: { bytes: Buffer; path: string; type: string }[] = [];
  const uploader = async (bytes: Buffer, path: string, type: string) => {
    uploads.push({ bytes, path, type });
    return "https://store.public.blob.vercel-storage.com/seo-content/image.webp";
  };
  const source = await sharp({
    create: {
      width: 2400,
      height: 1600,
      channels: 3,
      background: "#800020",
    },
  })
    .png()
    .toBuffer();
  const url = await uploadSeoContentImage(
    source,
    "admin_1",
    "image/png",
    uploader,
  );
  const uploaded = uploads[0];
  assert.ok(uploaded);
  assert.equal(url.includes("blob.vercel-storage.com"), true);
  assert.equal(uploaded.type, "image/webp");
  assert.match(uploaded.path, /^seo-content\/admin_1\/.+\.webp$/);
  const metadata = await sharp(uploaded.bytes).metadata();
  assert.equal(metadata.format, "webp");
  assert.ok((metadata.width || 0) <= 1920);

  console.log("SEO content image tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
