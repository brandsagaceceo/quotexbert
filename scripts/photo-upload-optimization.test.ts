import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import sharp from "sharp";

const moduleConstructor = require("node:module").Module as new (
  id: string,
) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}
const uploads: { bytes: Buffer; type: string; private: boolean }[] = [];
mock("@/lib/upload", {
  uploadImage: async (bytes: Buffer, _path: string, type: string) => {
    uploads.push({ bytes, type, private: false });
    return "https://example.test/portfolio.webp";
  },
  uploadPrivateImage: async (bytes: Buffer, _user: string, type: string) => {
    uploads.push({ bytes, type, private: true });
    return "/api/photos/private";
  },
  deletePrivateImage: async () => {},
  privatePhotoPath: () => null,
});
mock("@/lib/server-auth", {
  resolveAuthUser: async () => ({
    user: { dbUserId: "user", clerkUserId: "clerk" },
  }),
});
mock("@/lib/homeowner-auth", {
  resolveHomeownerIdentity: async () => ({
    success: true,
    user: { dbUserId: "user", clerkUserId: "clerk" },
  }),
});
const { POST } = require("../app/api/upload/route") as {
  POST: (request: NextRequest) => Promise<Response>;
};
function request(type: string, files: { bytes: Buffer; mime: string }[]) {
  const form = new FormData();
  form.set("type", type);
  files.forEach(({ bytes, mime }, index) =>
    form.append(
      `photos${index}`,
      new File([new Uint8Array(bytes)], `photo${index}`, { type: mime }),
    ),
  );
  return new NextRequest("http://localhost/api/upload", {
    method: "POST",
    body: form,
  });
}

async function main() {
  const image = await sharp({
    create: { width: 80, height: 50, channels: 3, background: "#800020" },
  })
    .png()
    .toBuffer();
  let response = await POST(
    request("leads", [{ bytes: image, mime: "image/png" }]),
  );
  assert.equal(response.status, 200);
  const lead = uploads[0];
  assert.ok(lead);
  assert.equal(lead.private, true);
  assert.deepEqual(lead.bytes, image);
  assert.equal(lead.type, "image/png");
  response = await POST(
    request("portfolio", [{ bytes: image, mime: "image/png" }]),
  );
  assert.equal(response.status, 200);
  const portfolio = uploads[1];
  assert.ok(portfolio);
  assert.equal(portfolio.type, "image/webp");
  assert.equal((await sharp(portfolio.bytes).metadata()).format, "webp");
  const logo = await sharp({
    create: { width: 600, height: 400, channels: 4, background: { r: 100, g: 20, b: 40, alpha: 0.3 } },
  }).png().toBuffer();
  response = await POST(request("logo", [{ bytes: logo, mime: "image/png" }]));
  assert.equal(response.status, 200);
  const uploadedLogo = uploads[2];
  assert.ok(uploadedLogo);
  assert.equal(uploadedLogo.type, "image/webp");
  assert.deepEqual(
    await sharp(uploadedLogo.bytes).ensureAlpha().raw().toBuffer(),
    await sharp(logo).ensureAlpha().raw().toBuffer(),
  );
  response = await POST(
    request("portfolio", [
      { bytes: image, mime: "image/png" },
      { bytes: image, mime: "image/jpeg" },
    ]),
  );
  assert.equal(response.status, 400);
  assert.equal(
    uploads.length,
    3,
    "invalid batches must not upload earlier files",
  );
  console.log(
    "Photo upload optimization and original preservation tests passed",
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
