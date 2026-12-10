import assert from "node:assert/strict";
import { optimizeBrowserPhoto } from "../lib/browser-photo-optimization";

let revoked = 0;
let supportsWebp = true;
let hasContext = true;
let outputSize = 10;
const qualities: number[] = [];
class FakeImage {
  naturalWidth = 1200;
  naturalHeight = 800;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_value: string) {
    this.onload?.();
  }
}
Object.defineProperty(globalThis, "window", {
  value: { Image: FakeImage },
  configurable: true,
});
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => (hasContext ? { drawImage: () => {} } : null),
      toBlob: (
        callback: (blob: Blob) => void,
        _type: string,
        quality: number,
      ) => {
        qualities.push(quality);
        callback(
          new Blob([new Uint8Array(outputSize)], {
            type: supportsWebp ? "image/webp" : "image/png",
          }),
        );
      },
    }),
  },
});
URL.createObjectURL = () => "blob:test";
URL.revokeObjectURL = () => {
  revoked++;
};

async function main() {
  const options = { width: 600, height: 600, maxUploadBytes: 1024 * 1024 };
  const source = new File([new Uint8Array(1000)], "photo.jpg", {
    type: "image/jpeg",
  });
  const result = await optimizeBrowserPhoto(source, options);
  assert.equal(result.type, "image/webp");
  assert.equal(result.name, "photo.webp");
  assert.ok(result.size < source.size);
  assert.equal(revoked, 1);
  supportsWebp = false;
  assert.strictEqual(await optimizeBrowserPhoto(source, options), source);
  await assert.rejects(
    () => optimizeBrowserPhoto(source, { ...options, maxUploadBytes: 10 }),
    /cannot compress/,
  );
  hasContext = false;
  await assert.rejects(
    () => optimizeBrowserPhoto(source, options),
    /cannot process/,
  );
  await assert.rejects(
    () =>
      optimizeBrowserPhoto(
        new File(["x"], "bad.gif", { type: "image/gif" }),
        options,
      ),
    /JPEG/,
  );
  await assert.rejects(
    () =>
      optimizeBrowserPhoto(
        new File([new Uint8Array(10 * 1024 * 1024 + 1)], "large.jpg", {
          type: "image/jpeg",
        }),
        options,
      ),
    /10 MB/,
  );
  assert.equal(revoked, 4);
  console.log("Browser photo optimization and fallback tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
