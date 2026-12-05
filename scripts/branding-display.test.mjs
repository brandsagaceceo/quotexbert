import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const branding = new URL("../public/branding/", import.meta.url);
const publicAssets = new URL("../public/", import.meta.url);
const names = ["quotexbert-qx-icon", "quotexbert-wordmark"];

test("display logos preserve the approved masters with a transparent border", async () => {
  for (const name of names) {
    const expected = await sharp(fileURLToPath(new URL(`${name}.png`, branding)))
      .trim({ threshold: 0 })
      .extend({
        top: 1, bottom: 1, left: 1, right: 1,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const actual = await sharp(fileURLToPath(new URL(`${name}-display.webp`, branding)))
      .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.equal(actual.info.width, expected.info.width, name);
    assert.equal(actual.info.height, expected.info.height, name);
    for (let offset = 0; offset < expected.data.length; offset += 4) {
      assert.equal(actual.data[offset + 3], expected.data[offset + 3], name);
      if (expected.data[offset + 3] !== 0) {
        assert.deepEqual(actual.data.subarray(offset, offset + 3), expected.data.subarray(offset, offset + 3));
      }
    }
  }
});

test("display logos remain substantially smaller than their masters", async () => {
  let masterBytes = 0;
  let displayBytes = 0;
  for (const name of names) {
    masterBytes += (await readFile(new URL(`${name}.png`, branding))).length;
    displayBytes += (await readFile(new URL(`${name}-display.webp`, branding))).length;
  }
  assert.ok(displayBytes <= masterBytes * 0.6, `${displayBytes} / ${masterBytes} bytes`);
});

test("generated web brand assets have the expected dimensions", async () => {
  const expected = new Map([
    ["favicon-16x16.png", [16, 16]],
    ["favicon-32x32.png", [32, 32]],
    ["favicon-192x192.png", [192, 192]],
    ["favicon-512x512.png", [512, 512]],
    ["apple-touch-icon.png", [180, 180]],
    ["maskable-icon-192.png", [192, 192]],
    ["maskable-icon-512.png", [512, 512]],
    ["og-image.png", [1200, 630]],
    ["twitter-image.png", [1200, 675]],
    ["branding/quotexbert-lockup.png", [760, 160]],
  ]);

  for (const [name, [width, height]] of expected) {
    const metadata = await sharp(
      fileURLToPath(new URL(name, publicAssets)),
    ).metadata();
    assert.equal(metadata.width, width, name);
    assert.equal(metadata.height, height, name);
  }
});

test("app favicon is a valid 32px ICO containing a PNG image", async () => {
  const ico = await readFile(new URL("../app/favicon.ico", import.meta.url));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 1);
  assert.equal(ico[6], 32);
  assert.equal(ico[7], 32);
  assert.equal(ico.readUInt32LE(14), ico.length - ico.readUInt32LE(18));

  const png = ico.subarray(ico.readUInt32LE(18));
  const metadata = await sharp(png).metadata();
  assert.equal(metadata.format, "png");
  assert.equal(metadata.width, 32);
  assert.equal(metadata.height, 32);
});

test("PWA manifest references available QX icons and burgundy theme color", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("../public/manifest.json", import.meta.url), "utf8"),
  );
  const globalStyles = await readFile(
    new URL("../app/globals.css", import.meta.url),
    "utf8",
  );
  const brand = globalStyles.match(/--brand:\s*(#[\da-fA-F]{6})/)?.[1];
  assert.ok(brand, "global brand token should be defined");
  assert.equal(manifest.theme_color, brand);
  assert.ok(
    manifest.icons.some((icon) => icon.purpose === "maskable"),
    "manifest should include maskable icons",
  );

  for (const icon of manifest.icons) {
    const name = icon.src.split("?")[0].replace(/^\/+/, "");
    await readFile(new URL(name, publicAssets));
  }

  const androidColors = await readFile(
    new URL(
      "../android/app/src/main/res/values/colors.xml",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(androidColors, new RegExp(`<color name="colorPrimary">${brand}</color>`));
  assert.match(androidColors, new RegExp(`<color name="colorAccent">${brand}</color>`));
});

test("favicon aliases and social metadata use the versioned QX assets", async () => {
  for (const name of ["favicon.svg", "icon.svg"]) {
    const asset = await readFile(new URL(name, publicAssets), "utf8");
    assert.match(asset, /data:image\/png;base64,/i, name);
    assert.doesNotMatch(asset, /robot/i, name);
  }
  const logo = await readFile(new URL("logo.svg", publicAssets), "utf8");
  assert.match(logo, /data:image\/webp;base64,/i);
  assert.doesNotMatch(logo, /robot/i);

  const layout = await readFile(
    new URL("../app/layout.tsx", import.meta.url),
    "utf8",
  );
  assert.match(layout, /og-image\.png\?v=\$\{BRAND_ASSET_VERSION\}/);
  assert.match(layout, /twitter-image\.png\?v=\$\{BRAND_ASSET_VERSION\}/);
  assert.match(layout, /favicon\.ico\?v=\$\{BRAND_ASSET_VERSION\}/);

  const email = await readFile(new URL("../lib/email.ts", import.meta.url), "utf8");
  assert.match(email, /quotexbert-lockup\.png\?v=qx-brand-1/);
  const notifications = await readFile(
    new URL("../lib/hooks/useMessageNotifications.ts", import.meta.url),
    "utf8",
  );
  assert.match(notifications, /favicon-192x192\.png\?v=qx-brand-1/);
  assert.match(notifications, /favicon-32x32\.png\?v=qx-brand-1/);
});

test("native launcher icons use approved QX artwork at platform dimensions", async () => {
  const androidSizes = new Map([
    ["mdpi", 48],
    ["hdpi", 72],
    ["xhdpi", 96],
    ["xxhdpi", 144],
    ["xxxhdpi", 192],
  ]);

  for (const [density, size] of androidSizes) {
    const path = new URL(
      `../android/app/src/main/res/mipmap-${density}/ic_launcher.png`,
      import.meta.url,
    );
    const metadata = await sharp(fileURLToPath(path)).metadata();
    assert.equal(metadata.width, size, density);
    assert.equal(metadata.height, size, density);
  }

  const iosIcon = await sharp(
    fileURLToPath(
      new URL(
        "../ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png",
        import.meta.url,
      ),
    ),
  ).metadata();
  assert.equal(iosIcon.width, 1024);
  assert.equal(iosIcon.height, 1024);
});
