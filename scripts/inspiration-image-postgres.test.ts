import assert from "node:assert/strict";
import { prisma } from "../lib/prisma";

const Module = require("node:module").Module as new (id: string) => NodeModule;
const media = require("../lib/inspiration/media") as typeof import("../lib/inspiration/media");
const filename = require.resolve("@/lib/inspiration/media");
const mock = new Module(filename);
mock.filename = filename;
mock.loaded = true;
let fail = true;
const removed: string[] = [];
mock.exports = {
  ...media,
  deleteInspirationImage: async (pathname: string) => {
    if (fail && pathname.endsWith("/extra.webp")) throw new Error("storage unavailable");
    removed.push(pathname);
  },
};
require.cache[filename] = mock;
const { deactivateDeletedAccount } = require("../lib/homeowner-property-document-erasure") as typeof import("../lib/homeowner-property-document-erasure");
const { reconcileInspirationImages } = require("../lib/inspiration/image-reconciliation") as typeof import("../lib/inspiration/image-reconciliation");

async function main() {
  const marker = process.env.QX_LAUNCH_TEST_MARKER ?? "";
  assert.match(marker, /^[0-9a-f]{32}$/);
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55439");
  assert.equal(url.pathname, `/qx_launch_${marker}`);
  const guard = await prisma.$queryRaw<Array<{ identity: string }>>`SELECT identity FROM qx_launch_guard.identity`;
  assert.equal(guard[0]?.identity, marker);
  Object.assign(process.env, {
    INSPIRATION_GALLERY_DATABASE_READY: "true",
    INSPIRATION_IMAGE_REGISTRY_DATABASE_READY: "true",
    INSPIRATION_IMAGE_RECONCILIATION_ENABLED: "true",
    VERCEL_ENV: "production",
    HOMEOWNER_PROPERTY_DOCUMENTS_DATABASE_READY: "false",
  });
  const objects = await prisma.inspirationImageObject.findMany({ orderBy: { pathname: "asc" } });
  assert.equal(objects.length, 2, "migration backfills primary and additional gallery images");
  assert.ok(objects.every((object) => object.ownerId === "launch-homeowner" && object.state === "attached"));
  await prisma.inspirationPost.update({ where: { id: "gallery-fixture" }, data: { status: "published", publishedAt: new Date() } });
  await deactivateDeletedAccount("launch-homeowner");
  assert.equal((await prisma.inspirationPost.findUniqueOrThrow({ where: { id: "gallery-fixture" } })).status, "hidden");
  assert.equal(await prisma.inspirationImageObject.count({ where: { state: "deleting" } }), 2);
  const now = new Date(Date.now() + 1000);
  const first = await reconcileInspirationImages(now);
  assert.equal(first.failed, 1);
  assert.equal(await prisma.inspirationPostImage.count(), 0);
  assert.equal((await prisma.inspirationPost.findUniqueOrThrow({ where: { id: "gallery-fixture" } })).imagePath, null);
  assert.equal(await prisma.inspirationImageObject.count({ where: { state: "deleting" } }), 2, "failed paths remain durable");
  fail = false;
  await reconcileInspirationImages(new Date(now.getTime() + 86400000));
  assert.ok(removed.some((pathname) => pathname.endsWith("/extra.webp")));
  assert.equal(removed.filter((pathname) => pathname.endsWith("/main.webp")).length, 2, "tombstones catch late writes");

  let release!: () => void;
  let locked!: () => void;
  const hasLock = new Promise<void>((resolve) => { locked = resolve; });
  const proceed = new Promise<void>((resolve) => { release = resolve; });
  const uploadReservation = prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"launch-contractor"}))`;
    await tx.inspirationImageObject.create({ data: {
      pathname: "inspiration-submissions/launch-contractor/pending.webp", ownerId: "launch-contractor",
      nextCheckAt: new Date(Date.now() + 3600000),
    } });
    locked();
    await proceed;
  });
  await hasLock;
  let deactivated = false;
  const deletion = deactivateDeletedAccount("launch-contractor").then(() => { deactivated = true; });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(deactivated, false, "deactivation waits for an in-flight reservation");
  release();
  await Promise.all([uploadReservation, deletion]);
  const late = await prisma.inspirationImageObject.findUniqueOrThrow({ where: { pathname: "inspiration-submissions/launch-contractor/pending.webp" } });
  assert.equal(late.state, "deleting", "late uploads remain queued");
  console.log("Isolated PostgreSQL gallery migration, erasure, retries and locking passed.");
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
