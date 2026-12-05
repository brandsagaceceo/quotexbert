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

let role = "homeowner";
let created: { contentType: string; status: string } | undefined;
mock("@/lib/server-auth", {
  resolveAuthUser: async () => ({ user: { dbUserId: "user" } }),
});
mock("@/lib/inspiration/media", {
  uploadInspirationImage: async () => "inspiration-submissions/user/test.webp",
  deleteInspirationImage: async () => {},
});
mock("@/lib/prisma", {
  prisma: {
    user: {
      findUnique: async () => ({
        id: "user",
        role,
        isActive: true,
        contractorProfile: role === "contractor" ? { id: "contractor" } : null,
      }),
    },
    $transaction: async (run: (tx: object) => Promise<unknown>) =>
      run({
        $executeRaw: async () => {},
        inspirationPost: {
          count: async () => 0,
          create: async ({
            data,
          }: {
            data: { contentType: string; status: string };
          }) => {
            created = data;
            return { id: "post", slug: "test", status: data.status };
          },
        },
      }),
  },
});
const { POST } = require("../app/api/inspiration/posts/route");

function request() {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    title: "Oak shelves",
    caption: "A useful storage idea.",
    imageAlt: "Oak shelves",
    category: "diy",
    contentType: "diy",
    ownershipConfirmed: "true",
    publicationPermissionConfirmed: "true",
    clientPermissionConfirmed: "true",
  }))
    data.set(key, value);
  data.set(
    "file",
    new File([new Uint8Array([1])], "test.webp", { type: "image/webp" }),
  );
  return new NextRequest("http://localhost/api/inspiration/posts", {
    method: "POST",
    body: data,
  });
}

async function main() {
  process.env.INSPIRATION_FEED_ENABLED = "true";
  process.env.INSPIRATION_DATABASE_READY = "true";
  process.env.VERCEL_ENV = "production";
  const homeowner = await POST(request());
  assert.equal(homeowner.status, 201);
  assert.equal(created?.contentType, "diy");
  assert.equal(created?.status, "pending");
  role = "contractor";
  const contractor = await POST(request());
  assert.equal(contractor.status, 400);
  console.log("Inspiration submission tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
