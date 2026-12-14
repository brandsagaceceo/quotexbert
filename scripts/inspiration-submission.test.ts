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
let contractorProfileActive = true;
let created:
  | {
      contentType: string;
      status: string;
      beforeAfter: boolean;
      imagePath: string | null;
      imageUrl: string | null;
      additionalImages?: { create: { imagePath: string; position: number }[] };
    }
  | undefined;
let uploadCount = 0;
let uploadError: Error | null = null;
let failOnUpload = 0;
let activeAtCreation = true;
let deactivateDuringUpload = false;
let pathSequence = 0;
const registered = new Map<string, string>();
const deletedPaths: string[] = [];
let portfolioQueryCount = 0;
let portfolioDownloads = 0;
mock("@/lib/server-auth", {
  resolveAuthUser: async () => ({ user: { dbUserId: "user" } }),
});
mock("@/lib/inspiration/media", {
  MAX_INSPIRATION_IMAGE_BYTES: 4 * 1024 * 1024,
  newInspirationImagePath: () => `inspiration-submissions/user/gallery-${++pathSequence}.webp`,
  uploadInspirationImage: async (_buffer: Buffer, _owner: string, reservedPath?: string) => {
    if (uploadError) throw uploadError;
    uploadCount++;
    if (reservedPath) assert.equal(registered.get(reservedPath), "pending", "register before writing to storage");
    if (reservedPath && deactivateDuringUpload) activeAtCreation = false;
    if (uploadCount === failOnUpload) throw new Error("IMAGE_FORMAT_INVALID");
    return reservedPath || "inspiration-submissions/user/test.webp";
  },
  deleteInspirationImage: async (imagePath: string) => { deletedPaths.push(imagePath); },
  downloadPortfolioImage: async () => {
    portfolioDownloads++;
    return Buffer.from("fictional image");
  },
});
mock("@/lib/prisma", {
  prisma: {
    user: {
      findUnique: async () => ({
        id: "user",
        role,
        isActive: true,
        contractorProfile:
          role === "contractor"
            ? { id: "contractor", isActive: contractorProfileActive }
            : null,
      }),
    },
    portfolioItem: {
      findFirst: async () => ({
        id: "portfolio",
        imageUrl: "https://example.public.blob.vercel-storage.com/image.webp",
        afterImages: "[]",
      }),
      findMany: async () => {
        portfolioQueryCount++;
        return [];
      },
    },
    $transaction: async (run: (tx: object) => Promise<unknown>) =>
      run({
        $executeRaw: async () => {},
        user: { findUnique: async () => ({ isActive: activeAtCreation }) },
        inspirationImageObject: {
          createMany: async ({ data }: { data: { pathname: string; state: string }[] }) => {
            for (const row of data) registered.set(row.pathname, row.state);
          },
          updateMany: async ({ where }: { where: { pathname: { in: string[] } } }) => {
            let count = 0;
            for (const path of where.pathname.in) {
              if (registered.get(path) === "pending") { registered.set(path, "attached"); count++; }
            }
            return { count };
          },
        },
        inspirationPost: {
          count: async () => 0,
          create: async ({
            data,
          }: {
            data: {
              contentType: string;
              status: string;
              beforeAfter: boolean;
              imagePath: string | null;
              imageUrl: string | null;
              additionalImages?: { create: { imagePath: string; position: number }[] };
            };
          }) => {
            created = data;
            return { id: "post", slug: "test", status: data.status };
          },
        },
      }),
  },
});
const { POST } = require("../app/api/inspiration/posts/route");
const {
  GET: portfolioOptions,
} = require("../app/api/inspiration/portfolio-options/route");

function request(
  fileSize = 1,
  mimeType = "image/webp",
  contentType = "diy",
  caption = "A useful storage idea.",
) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    title: "Oak shelves",
    caption,
    imageAlt: "Oak shelves",
    category: "diy",
    contentType,
    ownershipConfirmed: "true",
    publicationPermissionConfirmed: "true",
    clientPermissionConfirmed: "true",
  }))
    data.set(key, value);
  data.set(
    "file",
    new File([new Uint8Array(fileSize)], "test.webp", { type: mimeType }),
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

  const oversized = await POST(request(4 * 1024 * 1024 + 1));
  assert.equal(oversized.status, 413);
  assert.equal(uploadCount, 0);

  const unsupported = await POST(request(1, "image/gif"));
  assert.equal(unsupported.status, 400);
  assert.match((await unsupported.json()).error, /JPEG, PNG, or WebP/);

  const empty = await POST(request(0));
  assert.equal(empty.status, 400);
  assert.match((await empty.json()).error, /empty/);
  assert.equal(uploadCount, 0);

  uploadError = new Error("IMAGE_FORMAT_INVALID");
  const unreadableImage = await POST(request());
  assert.equal(unreadableImage.status, 400);
  assert.match((await unreadableImage.json()).error, /not a readable/);
  uploadError = null;
  assert.equal(uploadCount, 0);

  const homeowner = await POST(request());
  assert.equal(homeowner.status, 201);
  assert.equal(created?.contentType, "diy");
  assert.equal(created?.status, "pending");
  assert.equal((await POST(request(1, "image/webp", "sponsored"))).status, 400);

  const beforeAfter = await POST(request(1, "image/webp", "before_after"));
  assert.equal(beforeAfter.status, 201);
  assert.equal(created?.beforeAfter, true);

  role = "contractor";
  contractorProfileActive = false;
  const inactiveContractor = await POST(request());
  assert.equal(inactiveContractor.status, 403);
  assert.equal(uploadCount, 2);
  const inactiveOptions = await portfolioOptions();
  assert.deepEqual(await inactiveOptions.json(), { items: [] });
  assert.equal(portfolioQueryCount, 0);

  contractorProfileActive = true;
  assert.equal((await POST(request(1, "image/webp", "sponsored"))).status, 400);
  const contractor = await POST(request());
  assert.equal(contractor.status, 400);
  const solicitation = await POST(
    request(1, "image/webp", "contractor", "Contact me for a quote."),
  );
  assert.equal(solicitation.status, 400);
  assert.equal(uploadCount, 2);
  const projectPhoto = await POST(request(1, "image/webp", "contractor"));
  assert.equal(projectPhoto.status, 201);
  const contractorBeforeAfter = await POST(
    request(1, "image/webp", "before_after"),
  );
  assert.equal(contractorBeforeAfter.status, 201);
  assert.equal(created?.beforeAfter, true);
  const portfolioRequest = request(1, "image/webp", "contractor");
  const portfolioForm = await portfolioRequest.formData();
  portfolioForm.set("portfolioItemId", "portfolio");
  const portfolio = await POST(
    new NextRequest("http://localhost/api/inspiration/posts", {
      method: "POST",
      body: portfolioForm,
    }),
  );
  assert.equal(portfolio.status, 201);
  assert.equal(portfolioDownloads, 1);
  assert.equal(created?.imagePath, "inspiration-submissions/user/test.webp");
  assert.equal(created?.imageUrl, null);

  role = "homeowner";
  const extraRequest = async (confirm: boolean) => {
    const form = await request(1, "image/webp", "before_after").formData();
    form.append("additionalFiles", new File(["after"], "after.webp", { type: "image/webp" }));
    form.set("genuineBeforeAfterConfirmed", String(confirm));
    return new NextRequest("http://localhost/api/inspiration/posts", { method: "POST", body: form });
  };
  const previousUploads = uploadCount;
  assert.equal((await POST(await extraRequest(true))).status, 400, "gallery is off by default");
  assert.equal(uploadCount, previousUploads);
  process.env.INSPIRATION_GALLERY_DATABASE_READY = "true";
  assert.equal((await POST(await extraRequest(true))).status, 400, "gallery requires durable reconciliation");
  process.env.INSPIRATION_IMAGE_REGISTRY_DATABASE_READY = "true";
  process.env.INSPIRATION_IMAGE_RECONCILIATION_ENABLED = "true";
  assert.equal((await POST(await extraRequest(false))).status, 400, "paired photos require confirmation");
  assert.equal(uploadCount, previousUploads);
  assert.equal((await POST(await extraRequest(true))).status, 201);
  assert.equal(uploadCount, previousUploads + 2);
  assert.equal(created?.additionalImages?.create.length, 1);
  assert.equal(created?.additionalImages?.create[0]?.position, 1);
  assert.equal(created?.status, "pending");
  assert.equal([...registered.values()].filter((state) => state === "attached").length, 2);
  deactivateDuringUpload = true;
  const deletedBeforeDeactivation = deletedPaths.length;
  assert.equal((await POST(await extraRequest(true))).status, 403);
  assert.equal(deletedPaths.length, deletedBeforeDeactivation + 2, "uploads are removed when the account becomes inactive");
  deactivateDuringUpload = false;
  activeAtCreation = true;
  const failingForm = await (await extraRequest(true)).formData();
  failingForm.append("additionalFiles", new File(["bad"], "bad.webp", { type: "image/webp" }));
  failOnUpload = uploadCount + 3;
  const failed = await POST(new NextRequest("http://localhost/api/inspiration/posts", { method: "POST", body: failingForm }));
  assert.equal(failed.status, 400);
  assert.equal(deletedPaths.length, deletedBeforeDeactivation + 4, "all previously uploaded private images are cleaned up");
  assert.equal([...registered.values()].filter((state) => state === "pending").length, 5, "interrupted uploads remain registered");
  console.log("Inspiration submission tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
