import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports;
  require.cache[filename] = module;
}

type Filter = {
  contractorId: string;
  startsAt: { gte: Date; lt?: Date };
  OR?: Array<{ startsAt: Date | { gt: Date }; id?: { gt: string } }>;
};
type Row = { id: string; startsAt: Date; contractorId: string };
const timestamp = new Date(Date.now() + 86400_000);
const makeRows = () => Array.from({ length: 105 }, (_, index) => ({
  id: `id-${String(index).padStart(3, "0")}`, startsAt: timestamp, contractorId: "owner",
}));
const jobs = [...makeRows(), { id: "other", startsAt: timestamp, contractorId: "other" }];
const customers = [...makeRows(), { id: "other", startsAt: timestamp, contractorId: "other" }];
function select(rows: Row[], where: Filter) {
  return rows.filter((row) => row.contractorId === where.contractorId &&
    row.startsAt >= where.startsAt.gte && (!where.startsAt.lt || row.startsAt < where.startsAt.lt) &&
    (!where.OR || where.OR.some((part) => part.startsAt instanceof Date
      ? row.startsAt.getTime() === part.startsAt.getTime() && (!part.id || row.id > part.id.gt)
      : row.startsAt > part.startsAt.gt)))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, 101);
}
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: "owner" } }) });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => ({ id: "owner", role: "contractor", isActive: true }) },
  jobAppointment: { findMany: async ({ where }: { where: Filter }) =>
    select(jobs, where).map((row) => ({ ...row, job: { id: "job", title: "Job" } })) },
  contractorCustomerAppointment: { findMany: async ({ where }: { where: Filter & { customer: { contractorId: string } } }) => {
    assert.equal(where.customer.contractorId, "owner");
    return select(customers, where).map((row) => ({ ...row, customer: { id: "customer", name: "Customer" } }));
  } },
} });
const route = require("../app/api/contractor/appointments/route") as typeof import("../app/api/contractor/appointments/route");

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.JOB_APPOINTMENTS_ENABLED = "true";
  process.env.JOB_APPOINTMENTS_DATABASE_READY = "true";
  process.env.CONTRACTOR_CRM_ENABLED = "true";
  process.env.CONTRACTOR_CRM_DATABASE_READY = "true";
  process.env.CONTRACTOR_CRM_PREVIEW_ENABLED = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_CUSTOMER_APPOINTMENTS_ENABLED = "true";
  const query = new URLSearchParams({
    from: new Date(timestamp.getTime() - 3600_000).toISOString(),
    until: new Date(timestamp.getTime() + 3600_000).toISOString(),
  });
  const all: Array<{ kind: string; id: string }> = [];
  for (let page = 0; page < 3; page++) {
    const response = await route.GET(new Request(`http://localhost/appointments?${query}`));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.appointments.length, page === 2 ? 10 : 100);
    assert.equal(result.hasMore, page < 2);
    all.push(...result.appointments);
    if (result.nextCursor) query.set("cursor", result.nextCursor);
    else assert.equal(page, 2);
  }
  assert.equal(new Set(all.map(({ kind, id }) => `${kind}:${id}`)).size, 210);
  assert.deepEqual(all.map((row) => row.kind), [...Array(105).fill("customer"), ...Array(105).fill("job")]);
  assert.equal((await route.GET(new Request("http://localhost/appointments?cursor=invalid"))).status, 400);
  assert.equal((await route.GET(new Request(`http://localhost/appointments?cursor=${encodeURIComponent(JSON.stringify({ at: "bad", kind: "job", id: "x" }))}`))).status, 400);
  console.log("Calendar pagination preserves same-time appointments across both sources");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
