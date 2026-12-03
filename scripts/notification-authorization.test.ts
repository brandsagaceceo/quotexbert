import assert from "node:assert/strict";

type TestAuthResult =
  | {
      user: {
        dbUserId: string;
        clerkUserId: string;
        email: string;
        name: string;
      };
    }
  | { error: string; status: 401 | 404 };

type NotificationRow = {
  id: string;
  userId: string;
  read: boolean;
};

let authResult: TestAuthResult;
let listQueries: Array<{ where: { userId: { in: string[] } } }>;
let findQueries: Array<{ where: { id: string; userId: { in: string[] } } }>;
let updateQueries: Array<{ where: { id: string } }>;
let updateManyQueries: Array<{ where: { userId: { in: string[] }; read: boolean } }>;
const ownNotification: NotificationRow = {
  id: "notification-1",
  userId: "contractor-db-id",
  read: false,
};

const prismaMock = {
  notification: {
    findMany: async (args: { where: { userId: { in: string[] } } }) => {
      listQueries.push(args);
      return [ownNotification];
    },
    count: async () => 1,
    findFirst: async (args: {
      where: { id: string; userId: { in: string[] } };
    }) => {
      findQueries.push(args);
      return args.where.id === ownNotification.id ? ownNotification : null;
    },
    update: async (args: { where: { id: string } }) => {
      updateQueries.push(args);
      return { ...ownNotification, read: true };
    },
    updateMany: async (args: {
      where: { userId: { in: string[] }; read: boolean };
    }) => {
      updateManyQueries.push(args);
      return { count: 1 };
    },
  },
};

const ModuleConstructor = require("node:module").Module as new (
  id: string,
) => NodeModule;

function installModuleMock(
  specifier: string,
  exports: Record<string, unknown>,
) {
  const filename = require.resolve(specifier);
  const mockedModule = new ModuleConstructor(filename);
  mockedModule.filename = filename;
  mockedModule.loaded = true;
  mockedModule.exports = exports;
  require.cache[filename] = mockedModule;
}

installModuleMock("@/lib/prisma", { prisma: prismaMock });
installModuleMock("@/lib/server-auth", {
  resolveAuthUser: async () => authResult,
  matchesResolvedUserId: (
    requestedUserId: string | null,
    user: { dbUserId: string; clerkUserId: string },
  ) =>
    requestedUserId === user.dbUserId ||
    requestedUserId === user.clerkUserId,
});

const notificationsRoute = require("../app/api/notifications/route") as {
  GET: (request: Request) => Promise<Response>;
  PATCH: (request: Request) => Promise<Response>;
};

function request(
  url: string,
  method = "GET",
  body?: unknown,
): Request {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  return new Request(`http://localhost${url}`, init);
}

async function main() {
  listQueries = [];
  findQueries = [];
  updateQueries = [];
  updateManyQueries = [];
  authResult = {
    user: {
      dbUserId: "contractor-db-id",
      clerkUserId: "clerk-contractor-id",
      email: "private@example.test",
      name: "Contractor",
    },
  };

  const ownRead = await notificationsRoute.GET(
    request("/api/notifications?userId=clerk-contractor-id"),
  );
  assert.equal(ownRead.status, 200);
  const ownReadQuery = listQueries[0];
  assert.ok(ownReadQuery);
  assert.deepEqual(ownReadQuery.where.userId.in, [
    "contractor-db-id",
    "clerk-contractor-id",
  ]);
  assert.equal(updateQueries.length + updateManyQueries.length, 0);

  const queryCountBeforeForeignRead = listQueries.length;
  const foreignRead = await notificationsRoute.GET(
    request("/api/notifications?userId=another-user"),
  );
  assert.equal(foreignRead.status, 403);
  assert.equal(listQueries.length, queryCountBeforeForeignRead);

  authResult = { error: "Authentication required", status: 401 };
  const unauthenticatedRead = await notificationsRoute.GET(
    request("/api/notifications"),
  );
  assert.equal(unauthenticatedRead.status, 401);

  const unauthenticatedWrite = await notificationsRoute.PATCH(
    request("/api/notifications", "PATCH", {
      notificationId: ownNotification.id,
      userId: "clerk-contractor-id",
    }),
  );
  assert.equal(unauthenticatedWrite.status, 401);
  assert.equal(updateQueries.length + updateManyQueries.length, 0);

  authResult = {
    user: {
      dbUserId: "contractor-db-id",
      clerkUserId: "clerk-contractor-id",
      email: "private@example.test",
      name: "Contractor",
    },
  };
  const foreignWrite = await notificationsRoute.PATCH(
    request("/api/notifications", "PATCH", {
      notificationId: ownNotification.id,
      userId: "another-user",
    }),
  );
  assert.equal(foreignWrite.status, 403);
  assert.equal(updateQueries.length + updateManyQueries.length, 0);

  const ownWrite = await notificationsRoute.PATCH(
    request("/api/notifications", "PATCH", {
      notificationId: ownNotification.id,
      userId: "clerk-contractor-id",
    }),
  );
  assert.equal(ownWrite.status, 200);
  const ownFindQuery = findQueries[0];
  const ownUpdateQuery = updateQueries[0];
  assert.ok(ownFindQuery);
  assert.ok(ownUpdateQuery);
  assert.deepEqual(ownFindQuery.where.userId.in, [
    "contractor-db-id",
    "clerk-contractor-id",
  ]);
  assert.deepEqual(ownUpdateQuery.where, { id: ownNotification.id });

  const ownMarkAll = await notificationsRoute.PATCH(
    request("/api/notifications", "PATCH", {
      markAllAsRead: true,
      userId: "contractor-db-id",
    }),
  );
  assert.equal(ownMarkAll.status, 200);
  const ownMarkAllQuery = updateManyQueries[0];
  assert.ok(ownMarkAllQuery);
  assert.deepEqual(ownMarkAllQuery.where, {
    userId: { in: ["contractor-db-id", "clerk-contractor-id"] },
    read: false,
  });

  console.log("notification-authorization tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
