/**
 * Generate web, social, Capacitor, and iOS brand assets from the approved masters.
 * Run: node scripts/generate-favicons.mjs
 */
import sharp from "sharp";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = resolve(root, "public");
const iconPath = resolve(
  publicDir,
  "branding/quotexbert-qx-icon.png",
);
const wordmarkPath = resolve(
  publicDir,
  "branding/quotexbert-wordmark-display.webp",
);
const icon = await readFile(iconPath);
const wordmark = await readFile(wordmarkPath);
const iconData = `data:image/png;base64,${icon.toString("base64")}`;
const wordmarkData = `data:image/webp;base64,${wordmark.toString("base64")}`;
const faviconIcon = await sharp(icon).resize(64, 64).png().toBuffer();
const faviconIconData = `data:image/png;base64,${faviconIcon.toString("base64")}`;
const logoIcon = await sharp(icon)
  .resize(120, 120)
  .webp({ quality: 92, alphaQuality: 100 })
  .toBuffer();
const logoIconData = `data:image/webp;base64,${logoIcon.toString("base64")}`;
const globalStyles = await readFile(resolve(root, "app/globals.css"), "utf8");

function readBrandColor(name) {
  const value = globalStyles.match(new RegExp(`--${name}:\\s*(#[\\da-fA-F]{6})`))?.[1];
  if (!value) {
    throw new Error(`Missing --${name} design token in app/globals.css`);
  }
  return value;
}

const brand = readBrandColor("brand");
const brandDark = readBrandColor("brand-dark");
const brandRgb = {
  r: Number.parseInt(brand.slice(1, 3), 16),
  g: Number.parseInt(brand.slice(3, 5), 16),
  b: Number.parseInt(brand.slice(5, 7), 16),
  alpha: 1,
};
const manifestPath = resolve(publicDir, "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
manifest.theme_color = brand;
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

async function writeIconPng(destination, size) {
  const output = await sharp(icon)
    .resize(size, size, { fit: "contain" })
    .png()
    .toBuffer();
  await writeFile(destination, output);
  return output;
}

async function writeMaskableIcon(destination, size) {
  const mark = await sharp(icon)
    .resize(size, size, { fit: "contain" })
    .png()
    .toBuffer();
  const background = await sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: brandRgb,
    },
  })
    .composite([{ input: mark, left: 0, top: 0 }])
    .png()
    .toBuffer();
  await writeFile(destination, background);
}

function toIco(png, size) {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  header[6] = size === 256 ? 0 : size;
  header[7] = size === 256 ? 0 : size;
  header[8] = 0;
  header[9] = 0;
  header.writeUInt16LE(1, 10);
  header.writeUInt16LE(32, 12);
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(header.length, 18);
  return Buffer.concat([header, png]);
}

function iconSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" role="img" aria-label="QuoteXbert QX icon"><image href="${faviconIconData}" width="64" height="64" preserveAspectRatio="xMidYMid meet"/></svg>\n`;
}

function logoSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="160" viewBox="0 0 760 160" role="img" aria-label="QuoteXbert"><image href="${logoIconData}" x="0" y="22" width="120" height="116" preserveAspectRatio="xMidYMid meet"/><image href="${wordmarkData}" x="146" y="29" width="590" height="102" preserveAspectRatio="xMidYMid meet"/></svg>\n`;
}

function socialSvg(height) {
  const iconY = Math.round(height * 0.24);
  const wordmarkY = iconY + 68;
  const taglineY = Math.round(height * 0.76);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${height}" viewBox="0 0 1200 ${height}" role="img" aria-label="QuoteXbert instant home renovation estimates"><rect width="1200" height="${height}" fill="#ffffff"/><image href="${iconData}" x="130" y="${iconY}" width="250" height="242" preserveAspectRatio="xMidYMid meet"/><image href="${wordmarkData}" x="422" y="${wordmarkY}" width="650" height="113" preserveAspectRatio="xMidYMid meet"/><text x="600" y="${taglineY}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="36" font-weight="600" fill="${brand}">Instant Home Renovation Estimates</text><rect x="0" y="${height - 12}" width="1200" height="12" fill="${brand}"/></svg>\n`;
}

async function writeSocialAsset(name, height) {
  const iconY = Math.round(height * 0.24);
  const wordmarkY = iconY + 68;
  const taglineY = Math.round(height * 0.76);
  const iconImage = await sharp(icon)
    .resize(242, 242)
    .png()
    .toBuffer();
  const wordmarkImage = await sharp(wordmark)
    .resize({ width: 650 })
    .png()
    .toBuffer();
  const overlay = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${height}"><text x="600" y="${taglineY}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="36" font-weight="600" fill="${brand}">Instant Home Renovation Estimates</text><rect x="0" y="${height - 12}" width="1200" height="12" fill="${brand}"/></svg>`,
  );
  const svg = Buffer.from(socialSvg(height));
  await writeFile(resolve(publicDir, `${name}.svg`), svg);
  await sharp({
    create: {
      width: 1200,
      height,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  })
    .composite([
      { input: iconImage, left: 130, top: iconY },
      { input: wordmarkImage, left: 422, top: wordmarkY },
      { input: overlay, left: 0, top: 0 },
    ])
    .png()
    .toFile(resolve(publicDir, `${name}.png`));
}

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? walk(path) : [path];
    }),
  );
  return nested.flat();
}

const faviconSizes = [
  ["favicon-16x16.png", 16],
  ["favicon-32x32.png", 32],
  ["favicon-192x192.png", 192],
  ["favicon-512x512.png", 512],
  ["apple-touch-icon.png", 180],
];

const faviconBuffers = new Map();
for (const [name, size] of faviconSizes) {
  faviconBuffers.set(
    name,
    await writeIconPng(resolve(publicDir, name), size),
  );
}
await writeMaskableIcon(resolve(publicDir, "maskable-icon-192.png"), 192);
await writeMaskableIcon(resolve(publicDir, "maskable-icon-512.png"), 512);
await writeFile(resolve(publicDir, "favicon.png"), faviconBuffers.get("favicon-512x512.png"));
await writeFile(
  resolve(root, "app/favicon.ico"),
  toIco(faviconBuffers.get("favicon-32x32.png"), 32),
);

await writeFile(resolve(publicDir, "favicon.svg"), iconSvg());
await writeFile(resolve(publicDir, "icon.svg"), iconSvg());
await writeFile(resolve(publicDir, "logo.svg"), logoSvg());

const lockupIcon = await sharp(icon)
  .resize(116, 116)
  .png()
  .toBuffer();
const lockupWordmark = await sharp(wordmark)
  .resize({ width: 590 })
  .png()
  .toBuffer();
const lockup = await sharp({
  create: {
    width: 760,
    height: 160,
    channels: 4,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  },
})
  .composite([
    { input: lockupIcon, left: 2, top: 22 },
    { input: lockupWordmark, left: 146, top: 29 },
  ])
  .png()
  .toBuffer();
await writeFile(resolve(publicDir, "branding/quotexbert-lockup.png"), lockup);

await writeSocialAsset("og-image", 630);
await writeSocialAsset("twitter-image", 675);

const androidRes = resolve(root, "android/app/src/main/res");
const densities = [
  ["mdpi", 48, 108],
  ["hdpi", 72, 162],
  ["xhdpi", 96, 216],
  ["xxhdpi", 144, 324],
  ["xxxhdpi", 192, 432],
];

for (const [density, launcherSize, foregroundSize] of densities) {
  const mipmap = resolve(androidRes, `mipmap-${density}`);
  await mkdir(mipmap, { recursive: true });
  await writeIconPng(resolve(mipmap, "ic_launcher.png"), launcherSize);
  await writeIconPng(resolve(mipmap, "ic_launcher_round.png"), launcherSize);
  await writeIconPng(
    resolve(mipmap, "ic_launcher_foreground.png"),
    foregroundSize,
  );
}

await writeFile(
  resolve(androidRes, "drawable/ic_launcher_background.xml"),
  `<?xml version="1.0" encoding="utf-8"?>\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108"><path android:fillColor="${brand}" android:pathData="M0,0h108v108h-108z"/></vector>\n`,
);
await writeFile(
  resolve(androidRes, "values/ic_launcher_background.xml"),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="ic_launcher_background">${brand}</color></resources>\n`,
);
await writeFile(
  resolve(androidRes, "values/colors.xml"),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="colorPrimary">${brand}</color><color name="colorPrimaryDark">${brandDark}</color><color name="colorAccent">${brand}</color></resources>\n`,
);
await writeFile(
  resolve(androidRes, "drawable-v24/ic_launcher_foreground.xml"),
  `<?xml version="1.0" encoding="utf-8"?>\n<bitmap xmlns:android="http://schemas.android.com/apk/res/android" android:src="@mipmap/ic_launcher_foreground" android:gravity="center"/>\n`,
);

async function writeSplash(path) {
  const { width, height } = await sharp(path).metadata();
  if (!width || !height) {
    throw new Error(`Unable to read splash dimensions: ${relative(root, path)}`);
  }
  const size = Math.round(Math.min(width, height) * 0.28);
  const mark = await sharp(icon)
    .resize(size, size, { fit: "contain" })
    .png()
    .toBuffer();
  await sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  })
    .composite([
      {
        input: mark,
        left: Math.round((width - size) / 2),
        top: Math.round((height - size) / 2),
      },
    ])
    .png()
    .toFile(path);
}

const splashFiles = [
  ...(await walk(androidRes)).filter((path) => path.endsWith("splash.png")),
  ...(await walk(resolve(root, "ios/App/App/Assets.xcassets/Splash.imageset"))).filter(
    (path) => /splash.*\.png$/i.test(path),
  ),
];
for (const path of splashFiles) {
  await writeSplash(path);
}

const iosIcon = resolve(
  root,
  "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png",
);
const iosIconMark = await sharp(icon).resize(1024, 1024, { fit: "contain" }).png().toBuffer();
await sharp({
  create: {
    width: 1024,
    height: 1024,
    channels: 4,
    background: brandRgb,
  },
})
  .composite([{ input: iosIconMark, left: 0, top: 0 }])
  .png()
  .toFile(iosIcon);

console.log(
  `Generated QX website, social, Capacitor, and iOS assets with ${brand} accents.`,
);
