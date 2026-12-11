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

let role = "contractor";
let queryCount = 0;
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: "contractor-1" } }) });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => ({ id: "contractor-1", role, isActive: true }) },
  jobAppointment: { findMany: async ({ where, take }: { where: Record<string, unknown>; take: number }) => {
    queryCount++;
    assert.equal(where.contractorId, "contractor-1");
    assert.deepEqual(where.status, { in: ["requested", "confirmed"] });
    assert.deepEqual(where.job, { isSeeded: false, OR: [{ acceptedById: "contractor-1" }, { acceptedById: null, contractorId: "contractor-1" }] });
    assert.ok((where.startsAt as { gte: Date }).gte instanceof Date);
    assert.equal(take, 101);
    return Array.from({ length: 101 }, (_, index) => ({ id: String(index), startsAt: new Date(2030, 0, index + 1), job: { id: "job", title: "Job" } }));
  } },
} });
const route = require("../app/api/contractor/appointments/route") as typeof import("../app/api/contractor/appointments/route");
const calendarRequest = () => new Request("http://localhost/api/contractor/appointments");

async function main() {
  delete process.env.JOB_APPOINTMENTS_ENABLED;
  delete process.env.JOB_APPOINTMENTS_DATABASE_READY;
  delete process.env.CONTRACTOR_CUSTOMER_APPOINTMENTS_ENABLED;
  assert.equal((await route.GET(calendarRequest())).status, 503);
  assert.equal(queryCount, 0);
  process.env.JOB_APPOINTMENTS_ENABLED = "true";
  process.env.JOB_APPOINTMENTS_DATABASE_READY = "true";
  role = "homeowner";
  assert.equal((await route.GET(calendarRequest())).status, 403);
  assert.equal(queryCount, 0);
  role = "contractor";
  const response = await route.GET(calendarRequest());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const data = await response.json();
  assert.equal(data.appointments.length, 100);
  assert.equal(data.hasMore, true);
  console.log("Contractor appointment gate, scope and limit checks passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
