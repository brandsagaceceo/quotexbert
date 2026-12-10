import assert from "node:assert/strict";
import { NextRequest } from "next/server";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
const lead = { id: "job", title: "Kitchen", homeownerId: "homeowner", contractorId: "contractor", acceptedById: null, status: "assigned", isSeeded: false };
let privateReads = 0;
let created = 0;
const tx = {
  lead: { findUnique: async () => lead },
  user: { findUnique: async () => ({ notifyJobInApp: false }) },
  jobAppointment: {
    findMany: async ({ where }: { where: { OR: Array<{ contractorId?: string; homeownerId?: string }> } }) => {
      assert.deepEqual(where.OR, [{ contractorId: "contractor" }, { homeownerId: "homeowner" }]);
      return [];
    },
    create: async () => { created++; return { id: "appointment", status: "requested" }; },
  },
  contractorCustomerAppointment: {
    findMany: async ({ where }: { where: { contractorId: string } }) => {
      privateReads++;
      assert.equal(where.contractorId, "contractor");
      return [{ startsAt: tomorrow, durationMinutes: 60 }];
    },
  },
  notification: { create: async () => { throw new Error("unexpected notification"); } },
};
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: "contractor" } }) });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => ({ id: "contractor", role: "contractor", isActive: true }) },
  lead: { findUnique: async () => lead },
  $transaction: async (run: (transaction: typeof tx) => Promise<unknown>) => run(tx),
} });
const route = require("../app/api/jobs/[id]/appointments/route") as typeof import("../app/api/jobs/[id]/appointments/route");
const params = { params: Promise.resolve({ id: "job" }) };
const request = () => new NextRequest("http://localhost/jobs/job/appointments", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ startsAt: tomorrow.toISOString(), timeZone: "America/Toronto", durationMinutes: 60, note: "" }),
});

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.JOB_APPOINTMENTS_ENABLED = "true";
  process.env.JOB_APPOINTMENTS_DATABASE_READY = "true";
  delete process.env.CONTRACTOR_CUSTOMER_APPOINTMENTS_ENABLED;
  assert.equal((await route.POST(request(), params)).status, 201);
  assert.equal(privateReads, 0);
  process.env.CONTRACTOR_CRM_ENABLED = "true";
  process.env.CONTRACTOR_CRM_DATABASE_READY = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_CRM_PREVIEW_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_APPOINTMENTS_ENABLED = "true";
  assert.equal((await route.POST(request(), params)).status, 409);
  assert.equal(privateReads, 1);
  assert.equal(created, 1);
  console.log("Marketplace scheduling checks private customer conflicts only when enabled");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
