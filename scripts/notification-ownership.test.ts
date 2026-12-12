import assert from "node:assert/strict";
import { NextRequest } from "next/server";

const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let signedIn = false;
let queries = 0;
const notifications = [
  { id: "own", userId: "db-owner", read: false },
  { id: "other", userId: "db-other", read: false },
];
mock("@/lib/server-auth", {
  resolveAuthUser: async () => signedIn
    ? { user: { dbUserId: "db-owner", clerkUserId: "clerk-owner" } }
    : { error: "Authentication required", status: 401 },
});
mock("@/lib/prisma", {
  prisma: {
    notification: {
      findMany: async ({ where }: { where: { userId: string } }) => {
        queries++;
        return notifications.filter((item) => item.userId === where.userId);
      },
      count: async ({ where }: { where: { userId: string; read: boolean } }) => {
        queries++;
        return notifications.filter((item) => item.userId === where.userId && item.read === where.read).length;
      },
      findFirst: async ({ where }: { where: { id: string; userId: string } }) => {
        queries++;
        return notifications.find((item) => item.id === where.id && item.userId === where.userId) ?? null;
      },
      updateMany: async ({ where }: { where: { id?: string; userId: string; read?: boolean } }) => {
        queries++;
        const matching = notifications.filter((item) => item.userId === where.userId &&
          (where.id === undefined || item.id === where.id) &&
          (where.read === undefined || item.read === where.read));
        matching.forEach((item) => { item.read = true; });
        return { count: matching.length };
      },
    },
  },
});

const route = require("../app/api/notifications/route") as typeof import("../app/api/notifications/route");
const single = require("../app/api/notifications/mark-read/route") as typeof import("../app/api/notifications/mark-read/route");
const all = require("../app/api/notifications/mark-all-read/route") as typeof import("../app/api/notifications/mark-all-read/route");
function request(path: string, method: string, body?: object) {
  return new NextRequest(`https://preview.example${path}`, {
    method,
    ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
}

async function main() {
  assert.equal((await route.GET(request("/api/notifications?userId=db-other", "GET"))).status, 401);
  assert.equal((await all.POST(request("/api/notifications/mark-all-read", "POST", { userId: "db-other" }))).status, 401);
  assert.equal((await single.POST(request("/api/notifications/mark-read", "POST", { userId: "clerk-owner", notificationId: "own" }))).status, 401);
  assert.equal(queries, 0);
  signedIn = true;
  assert.equal((await route.GET(request("/api/notifications?userId=db-other", "GET"))).status, 403);
  assert.equal((await route.PATCH(request("/api/notifications", "PATCH", { userId: "db-other", markAllAsRead: true }))).status, 403);
  assert.equal((await single.POST(request("/api/notifications/mark-read", "POST", { userId: "db-other", notificationId: "other" }))).status, 403);
  assert.equal((await all.POST(request("/api/notifications/mark-all-read", "POST", { userId: "db-other" }))).status, 403);
  assert.equal(queries, 0);

  const own = await route.GET(request("/api/notifications?userId=clerk-owner", "GET"));
  assert.equal(own.status, 200);
  assert.match(own.headers.get("cache-control") || "", /no-store/);
  assert.deepEqual((await own.json()).notifications.map((item: { id: string }) => item.id), ["own"]);
  assert.equal((await route.PATCH(request("/api/notifications", "PATCH", { userId: "clerk-owner", notificationId: "other" }))).status, 404);
  assert.equal((await single.POST(request("/api/notifications/mark-read", "POST", { userId: "clerk-owner", notificationId: "other" }))).status, 404);
  assert.equal(notifications[1]?.read, false);
  assert.equal((await route.PATCH(request("/api/notifications", "PATCH", { userId: "clerk-owner", notificationId: "own" }))).status, 200);
  assert.equal(notifications[0]?.read, true);
  notifications[0]!.read = false;
  assert.equal((await single.POST(request("/api/notifications/mark-read", "POST", { userId: "clerk-owner", notificationId: "own" }))).status, 200);
  assert.equal(notifications[0]?.read, true);
  notifications[0]!.read = false;
  assert.equal((await all.POST(request("/api/notifications/mark-all-read", "POST", { userId: "db-owner" }))).status, 200);
  assert.equal(notifications[0]?.read, true);
  assert.equal(notifications[1]?.read, false);
  console.log("Notification ownership tests passed.");
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
