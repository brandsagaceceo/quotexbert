import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import {
  optimizeDisplayPhoto,
  validateOriginalPhoto,
  validatePhoto,
} from "../lib/image-optimization";

async function main() {
  const photo = await sharp(randomBytes(900 * 700 * 3), {
    raw: { width: 900, height: 700, channels: 3 },
  })
    .jpeg({ quality: 95 })
    .withMetadata()
    .toBuffer();
  const optimized = await optimizeDisplayPhoto(photo, {
    maxBytes: 5 * 1024 * 1024,
    width: 600,
    height: 600,
    declaredType: "image/jpeg",
  });
  const metadata = await sharp(optimized).metadata();
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.width, 600);
  assert.ok(metadata.height! <= 600);
  assert.ok(optimized.length <= 500 * 1024);
  assert.equal(metadata.exif, undefined);
  assert.equal(metadata.icc, undefined);
  assert.strictEqual(
    await optimizeDisplayPhoto(optimized, {
      maxBytes: 5 * 1024 * 1024,
      width: 600,
      height: 600,
      declaredType: "image/webp",
    }),
    optimized,
  );
  await assert.rejects(() => validatePhoto(photo, 1, "image/jpeg"));
  await assert.rejects(() => validatePhoto(photo, photo.length, "image/png"));
  await assert.rejects(() =>
    validatePhoto(Buffer.from("not an image"), 100, "image/jpeg"),
  );
  await assert.rejects(() =>
    validateOriginalPhoto(
      photo.subarray(0, Math.floor(photo.length / 2)),
      photo.length,
      "image/jpeg",
    ),
  );
  await validateOriginalPhoto(photo, photo.length, "image/jpeg");
  console.log("Image optimization and original-photo validation tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
