import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports;
  require.cache[filename] = module;
}
let actor = "owner";
let conflict = false;
let cleanups = 0;
const job = { id: "job", homeownerId: "owner", status: "in_progress", isSeeded: false, title: "Kitchen", photos: "[]", applications: [], aiEstimate: null };
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/marketplace-test-isolation", {
  homeownerLeadVisibilityWhere: () => ({ isSeeded: false }), isMarketplaceTestLead: () => false,
  marketplaceTestJobTitle: (value: string) => value,
});
mock("@/lib/private-photo-records", {
  privatePhotosBelongTo: (photos: string[]) => !photos.some((photo) => photo.includes("foreign")),
  deleteUnreferencedPrivatePhotos: async () => { cleanups++; },
});
mock("@/lib/prisma", { prisma: { lead: {
  findFirst: async ({ where }: { where: { id: string; homeownerId: string } }) =>
    where.id === job.id && where.homeownerId === job.homeownerId ? { ...job } : null,
  updateMany: async ({ where, data }: { where: { id: string; homeownerId: string; status: string; photos: string }; data: { photos?: string } }) => {
    if (conflict || where.id !== job.id || where.homeownerId !== job.homeownerId || where.status !== job.status || where.photos !== job.photos) return { count: 0 };
    Object.assign(job, data); return { count: 1 };
  },
} } });
const route = require("../app/api/homeowner/jobs/[id]/route") as typeof import("../app/api/homeowner/jobs/[id]/route");
const params = { params: Promise.resolve({ id: "job" }) };
const request = (body: object) => new Request("http://localhost", { method: "PATCH", body: JSON.stringify(body) }) as import("next/server").NextRequest;

async function main() {
  const photo = "https://example.test/photo.jpg";
  assert.equal((await route.PATCH(request({ photos: [photo] }), params)).status, 400);
  assert.equal((await route.PATCH(request({ photos: [photo], title: "Changed", confirmPhotoSharing: true, expectedPhotos: [] }), params)).status, 409);
  assert.equal((await route.PATCH(request({ photos: ["https://example.test/foreign"], confirmPhotoSharing: true, expectedPhotos: [] }), params)).status, 400);
  actor = "other";
  assert.equal((await route.PATCH(request({ photos: [photo], confirmPhotoSharing: true, expectedPhotos: [] }), params)).status, 404);
  actor = "owner"; conflict = true;
  assert.equal((await route.PATCH(request({ photos: [photo], confirmPhotoSharing: true, expectedPhotos: [photo] }), params)).status, 409);
  assert.equal((await route.PATCH(request({ photos: [photo], confirmPhotoSharing: true, expectedPhotos: [] }), params)).status, 409);
  assert.equal(cleanups, 0);
  conflict = false;
  assert.equal((await route.PATCH(request({ photos: [photo], confirmPhotoSharing: true, expectedPhotos: [] }), params)).status, 200);
  assert.equal(job.photos, JSON.stringify([photo]));
  assert.equal(cleanups, 1);
  assert.equal((await route.PATCH(request({ photos: [], confirmPhotoSharing: true, expectedPhotos: [] }), params)).status, 409);
  job.status = "assigned";
  assert.equal((await route.PATCH(request({ photos: [] }), params)).status, 200);
  job.status = "completed";
  assert.equal((await route.PATCH(request({ photos: [photo], confirmPhotoSharing: true }), params)).status, 409);
  console.log("Progress photo consent, ownership, status and stale-write checks passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
