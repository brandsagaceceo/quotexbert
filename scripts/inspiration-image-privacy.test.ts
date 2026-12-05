import assert from "node:assert/strict";
import { NextRequest } from "next/server";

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

let published = true;
mock("@/lib/prisma", {
  prisma: {
    inspirationPost: {
      findFirst: async ({
        where,
      }: {
        where: { status: string; publishedAt: unknown };
      }) => {
        assert.equal(where.status, "published");
        assert.deepEqual(where.publishedAt, { not: null });
        return published ? { imagePath: "test", imageUrl: null } : null;
      },
    },
  },
});
mock("@/lib/inspiration/media", {
  getInspirationImage: async () => ({
    blob: { contentType: "image/webp" },
    stream: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.close();
      },
    }),
  }),
  normalizeInspirationImage: async (bytes: Buffer) => bytes,
});
const { GET } = require("../app/api/inspiration/posts/[slug]/image/route");

async function main() {
  process.env.INSPIRATION_FEED_ENABLED = "true";
  process.env.INSPIRATION_DATABASE_READY = "true";
  const request = new NextRequest(
    "http://localhost/api/inspiration/posts/example/image",
  );
  const response = await GET(request, { params: { slug: "example" } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  published = false;
  const removed = await GET(request, { params: { slug: "example" } });
  assert.equal(removed.status, 404);
  console.log("Inspiration image privacy tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
