import assert from "node:assert/strict";
import { getNotificationActionUrl } from "../lib/notification-action-url";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}
let actor = "contractor-1";
let role = "contractor";
const row = { id: "appointment", contractorId: "contractor-1", confirmationRevision: 0, status: "requested",
  startsAt: new Date(Date.now() + 60 * 60 * 1000), durationMinutes: 60, officeType: "site_visit", customer: { contractorId: "contractor-1" } };
const notifications: Array<{ userId: string; type: string; message: string; relatedId: string }> = [];
const appointments = {
  findFirst: async ({ where }: { where: { id: string; contractorId?: string; confirmationRevision?: number; status: string } }) =>
    where.id === row.id && (!where.contractorId || where.contractorId === row.contractorId) &&
    (where.confirmationRevision === undefined || where.confirmationRevision === row.confirmationRevision) &&
    row.status === where.status ? row : null,
  updateMany: async ({ where }: { where: { id: string; contractorId: string; confirmationRevision: number; status: string } }) => {
    if (where.id !== row.id || where.contractorId !== row.contractorId || where.confirmationRevision !== row.confirmationRevision || row.status !== where.status) return { count: 0 };
    row.status = "confirmed"; row.confirmationRevision++;
    return { count: 1 };
  },
};
const tx = { contractorCustomerAppointment: appointments, notification: {
  create: async ({ data }: { data: { userId: string; type: string; message: string; relatedId: string } }) => { notifications.push(data); },
} };
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => ({ id: actor, role, isActive: true }) },
  contractorCustomerAppointment: appointments,
  $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx),
} });
const owner = require("../app/api/contractor/appointments/[appointmentId]/confirmation-link/route") as typeof import("../app/api/contractor/appointments/[appointmentId]/confirmation-link/route");
const inbound = require("../app/api/customer-appointment-confirmation/route") as typeof import("../app/api/customer-appointment-confirmation/route");
const policy = require("../lib/job-appointments/customer-confirmation") as typeof import("../lib/job-appointments/customer-confirmation");
const params = { params: Promise.resolve({ appointmentId: "appointment" }) };
const ownerRequest = () => new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" } });
const request = (token: string, action: string) => new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, action }) });

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.JOB_APPOINTMENTS_ENABLED = "true";
  process.env.JOB_APPOINTMENTS_DATABASE_READY = "true";
  process.env.CONTRACTOR_CRM_ENABLED = "true";
  process.env.CONTRACTOR_CRM_DATABASE_READY = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_CRM_PREVIEW_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_APPOINTMENTS_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_CONFIRMATION_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_CONFIRMATION_DATABASE_READY = "true";
  process.env.CONTRACTOR_CUSTOMER_CONFIRMATION_SECRET = "1".repeat(64);
  delete process.env.CONTRACTOR_CUSTOMER_CONFIRMATION_RATE_LIMIT_READY;
  assert.equal((await owner.POST(ownerRequest(), params)).status, 503);
  assert.equal((await inbound.POST(request("anything", "preview"))).status, 503);
  process.env.CONTRACTOR_CUSTOMER_CONFIRMATION_RATE_LIMIT_READY = "true";
  role = "homeowner";
  assert.equal((await owner.POST(ownerRequest(), params)).status, 403);
  role = "contractor";
  actor = "contractor-2";
  assert.equal((await owner.POST(ownerRequest(), params)).status, 404);
  actor = "contractor-1";
  const token = (await (await owner.POST(ownerRequest(), params)).json()).token as string;
  assert.ok(token);
  assert.equal(policy.readCustomerConfirmationToken(token, Date.now() + 25 * 60 * 60 * 1000), null);
  const [payload, signature] = token.split(".");
  assert.ok(payload && signature);
  const altered = `${payload}.${signature[0] === "a" ? "b" : "a"}${signature.slice(1)}`;
  assert.equal((await inbound.POST(request(altered, "preview"))).status, 410);
  const preview = await (await inbound.POST(request(token, "preview"))).json();
  assert.equal(preview.appointment.officeType, "site_visit");
  assert.equal(preview.appointment.durationMinutes, 60);
  assert.equal(preview.appointment.customer, undefined);
  row.confirmationRevision++;
  assert.equal((await inbound.POST(request(token, "confirm"))).status, 410);
  const current = (await (await owner.POST(ownerRequest(), params)).json()).token as string;
  assert.equal((await inbound.POST(request(current, "confirm"))).status, 200);
  assert.equal(row.status, "confirmed");
  assert.equal((await inbound.POST(request(current, "confirm"))).status, 410);
  assert.equal(notifications.length, 0);
  process.env.CONTRACTOR_CUSTOMER_CONFIRMATION_NOTIFICATIONS_ENABLED = "true";
  row.status = "requested";
  const next = (await (await owner.POST(ownerRequest(), params)).json()).token as string;
  assert.equal((await inbound.POST(request(next, "confirm"))).status, 200);
  assert.equal((await inbound.POST(request(next, "confirm"))).status, 410);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0]?.userId, "contractor-1");
  assert.equal(notifications[0]?.relatedId, "appointment");
  assert.equal(notifications[0]?.type, "customer_appointment_confirmed");
  assert.equal(getNotificationActionUrl({ type: "customer_appointment_confirmed" }), "/contractor/appointments");
  console.log("Customer confirmation gates, signed links, ownership and replay checks passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
