import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import sharp from "sharp";

const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let actor = "owner";
let source: Buffer = Buffer.alloc(0);
let reads = 0;
let visibleLead = false;
mock("@/lib/server-auth", {
  resolveAuthUser: async () => ({ user: { dbUserId: actor } }),
});
mock("@/lib/upload", {
  isPrivatePhotoPathname: (path: string) => path === "homeowner-photos/owner/photo.png",
  privatePhotoUrl: () => "/api/private-photo?pathname=homeowner-photos%2Fowner%2Fphoto.png",
  getPrivateImage: async () => {
    reads++;
    return {
      blob: { contentType: "image/png" },
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(source));
          controller.close();
        },
      }),
    };
  },
});
mock("@/lib/prisma", {
  prisma: {
    user: { findUnique: async () => ({ role: "contractor", isActive: true }) },
    lead: { findFirst: async () => ({ id: "lead" }) },
  },
});
mock("@/lib/subscription-access", {
  getVisibleLeads: async () => [{ id: "lead", hasAccess: visibleLead }],
});
mock("@/lib/marketplace-test-isolation", { marketplaceTestLeadWhereForContractor: () => null });

const { GET } = require("../app/api/private-photo/route") as {
  GET: (request: NextRequest) => Promise<Response>;
};
const request = (variant = "") => new NextRequest(
  `http://localhost/api/private-photo?pathname=homeowner-photos%2Fowner%2Fphoto.png${variant}`,
);

async function main() {
  source = await sharp({
    create: { width: 1200, height: 800, channels: 3, background: "#800020" },
  }).png().toBuffer();
  actor = "other";
  assert.equal((await GET(request("&variant=thumbnail"))).status, 404);
  assert.equal((await GET(request("&variant=medium"))).status, 404);
  assert.equal(reads, 0);
  visibleLead = true;
  assert.equal((await GET(request("&variant=medium"))).status, 200);
  actor = "owner";
  const thumb = await GET(request("&variant=thumbnail"));
  assert.equal(thumb.status, 200);
  assert.equal(thumb.headers.get("content-type"), "image/webp");
  assert.equal(thumb.headers.get("cache-control"), "private, no-store");
  const metadata = await sharp(Buffer.from(await thumb.arrayBuffer())).metadata();
  assert.equal(metadata.format, "webp");
  assert.ok(metadata.width && metadata.width <= 480);
  const medium = await GET(request("&variant=medium"));
  assert.equal(medium.status, 200);
  assert.equal(medium.headers.get("content-type"), "image/webp");
  assert.equal(medium.headers.get("cache-control"), "private, no-store");
  const mediumMetadata = await sharp(Buffer.from(await medium.arrayBuffer())).metadata();
  assert.equal(mediumMetadata.width, 960);
  assert.equal(mediumMetadata.height, 640);
  const original = await GET(request());
  assert.equal(original.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), source);
  console.log("Private photo thumbnail authorization and original tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
