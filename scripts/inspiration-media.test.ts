import assert from "node:assert/strict";
import sharp from "sharp";
import {
  isInspirationImagePath,
  normalizeInspirationImage,
} from "../lib/inspiration/media";

async function main() {
  const image = await sharp({
    create: { width: 2000, height: 1000, channels: 3, background: "#800020" },
  })
    .png()
    .toBuffer();
  const normalized = await normalizeInspirationImage(image);
  const metadata = await sharp(normalized).metadata();
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.width, 1600);
  assert.equal(metadata.height, 800);
  const feedMetadata = await sharp(await normalizeInspirationImage(image, "feed")).metadata();
  assert.equal(feedMetadata.width, 960);
  assert.equal(feedMetadata.height, 480);
  const smallMetadata = await sharp(await normalizeInspirationImage(image, "feed-small")).metadata();
  assert.equal(smallMetadata.width, 640);
  assert.equal(smallMetadata.height, 320);
  await assert.rejects(() =>
    normalizeInspirationImage(Buffer.from("not an image")),
  );
  assert.equal(
    isInspirationImagePath("inspiration-submissions/user/photo.webp"),
    true,
  );
  assert.equal(
    isInspirationImagePath("inspiration-submissions/user/../photo.webp"),
    false,
  );
  console.log("Inspiration media tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
