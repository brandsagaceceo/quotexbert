import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let uploaded: { pathname: string; addRandomSuffix: boolean; allowOverwrite: boolean } | undefined;
mock("@vercel/blob", {
  put: async (pathname: string, _body: Buffer, options: { addRandomSuffix: boolean; allowOverwrite: boolean }) => {
    uploaded = { pathname, ...options };
  },
  get: async () => null,
  del: async () => {},
});
mock("@/lib/upload", { getPrivateBlobCredentials: () => ({ token: "fictional" }) });
mock("@/lib/image-optimization", { optimizeDisplayPhoto: async (input: Buffer) => input });
const { uploadInspirationImage } = require("../lib/inspiration/media") as typeof import("../lib/inspiration/media");

async function main() {
  const pathname = "inspiration-submissions/owner/reserved.webp";
  assert.equal(await uploadInspirationImage(Buffer.from("image"), "owner", pathname), pathname);
  assert.equal(uploaded?.pathname, pathname);
  assert.equal(uploaded?.addRandomSuffix, false);
  assert.equal(uploaded?.allowOverwrite, false);
  await assert.rejects(uploadInspirationImage(Buffer.from("image"), "owner", "inspiration-submissions/other/image.webp"), /INVALID_IMAGE_OWNER/);
  console.log("Inspiration upload uses the reserved owner-scoped path.");
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
