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
let actor = "contractor-1";
let conflict = false;
let serializableFailure = false;
let revisionUpdates = 0;
let projectMismatch = false;
let selectedProjectRelation = false;
let jobRange: { gte: Date; lt?: Date } | null = null;
let customerRange: { gte: Date; lt?: Date } | null = null;
let customerAppointment: { id: string; contractorId: string; customerId: string; startsAt: Date; durationMinutes: number; status: string; officeType: string; note: string | null; privateProjectId?: string } | null = null;
const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
const findAppointment = async ({ where }: { where: { id: string; contractorId: string; customer: { contractorId: string } } }) =>
  customerAppointment && where.id === customerAppointment.id && where.contractorId === customerAppointment.contractorId && where.customer.contractorId === actor
    ? { status: customerAppointment.status } : null;
const updateAppointment = async ({ where, data }: { where: { contractorId: string; status: string }; data: { status: string; startsAt?: Date; durationMinutes?: number; note?: string | null; confirmationRevision?: { increment: number } } }) => {
  if (!customerAppointment || where.contractorId !== customerAppointment.contractorId || where.status !== customerAppointment.status) return { count: 0 };
  const { confirmationRevision, ...fields } = data;
  if (confirmationRevision) revisionUpdates += confirmationRevision.increment;
  Object.assign(customerAppointment, fields);
  return { count: 1 };
};
const tx = {
  contractorCustomer: { findFirst: async ({ where }: { where: { id: string; contractorId: string } }) =>
    where.id === "customer-1" && where.contractorId === "contractor-1" ? { id: where.id } : null },
  savedProject: { findFirst: async ({ where }: { where: { id: string; homeownerId: null; privateCustomerId: string; privateCustomer: { contractorId: string } } }) => {
    assert.equal(where.homeownerId, null);
    return where.id === "project-1" && where.privateCustomerId === "customer-1" && where.privateCustomer.contractorId === "contractor-1" ? { id: where.id } : null;
  } },
  jobAppointment: {
    findMany: async ({ where }: { where: { OR: Array<{ contractorId?: string }> } }) => {
      assert.equal(where.OR[0]?.contractorId, actor);
      return conflict ? [{ startsAt: tomorrow, durationMinutes: 60 }] : [];
    },
  },
  contractorCustomerAppointment: {
    findMany: async ({ where }: { where: { contractorId: string; id?: { not: string } } }) => {
      assert.equal(where.contractorId, actor);
      return customerAppointment && customerAppointment.contractorId === actor && customerAppointment.status !== "cancelled" && where.id?.not !== customerAppointment.id
        ? [{ startsAt: customerAppointment.startsAt, durationMinutes: customerAppointment.durationMinutes }] : [];
    },
    findFirst: findAppointment,
    updateMany: updateAppointment,
    create: async ({ data }: { data: Omit<NonNullable<typeof customerAppointment>, "id" | "status"> }) => {
      customerAppointment = { ...data, id: "appointment-1", status: "requested" };
      return { id: customerAppointment.id };
    },
  },
};
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => ({ id: actor, role: "contractor", isActive: true }) },
  $transaction: async (run: (transaction: typeof tx) => Promise<unknown>, options: { isolationLevel: string }) => {
    assert.equal(options.isolationLevel, "Serializable");
    if (serializableFailure) throw Object.assign(new Error("conflict"), { code: "P2034" });
    return run(tx);
  },
  jobAppointment: {
    findMany: async ({ where }: { where: { contractorId: string; startsAt: { gte: Date; lt?: Date } } }) => {
      assert.equal(where.contractorId, actor);
      jobRange = where.startsAt;
      return [];
    },
  },
  contractorCustomerAppointment: {
    findMany: async ({ where, select }: { where: { contractorId: string; startsAt: { gte: Date; lt?: Date }; customer?: { contractorId: string } }; select: { privateProject?: object } }) => {
      assert.equal(where.contractorId, actor);
      customerRange = where.startsAt;
      assert.equal(where.customer?.contractorId, actor);
      selectedProjectRelation = Boolean(select.privateProject);
      return customerAppointment && customerAppointment.contractorId === actor
        ? [{ ...customerAppointment, customer: { id: "customer-1", name: "Customer" },
          ...(select.privateProject && customerAppointment.privateProjectId ? { privateProject: { id: customerAppointment.privateProjectId, title: "Kitchen", privateCustomerId: projectMismatch ? "other-customer" : "customer-1", homeownerId: null } } : {}) }] : [];
    },
    findFirst: findAppointment,
    updateMany: updateAppointment,
  },
} });
const routes = require("../app/api/contractor/appointments/route") as typeof import("../app/api/contractor/appointments/route");
const individual = require("../app/api/contractor/appointments/[appointmentId]/route") as typeof import("../app/api/contractor/appointments/[appointmentId]/route");
const input = { customerId: "customer-1", officeType: "site_visit", startsAt: tomorrow.toISOString(), durationMinutes: 60, timeZone: "America/Toronto", note: "Visit" };
const request = (body: object, method = "POST") => new Request("http://localhost/appointments", { method, body: JSON.stringify(body) });
const calendarRequest = () => new Request("http://localhost/appointments");
const params = { params: Promise.resolve({ appointmentId: "appointment-1" }) };

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.JOB_APPOINTMENTS_ENABLED = "true";
  process.env.JOB_APPOINTMENTS_DATABASE_READY = "true";
  process.env.CONTRACTOR_CRM_ENABLED = "true";
  process.env.CONTRACTOR_CRM_DATABASE_READY = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_CRM_PREVIEW_ENABLED = "true";
  delete process.env.CONTRACTOR_CUSTOMER_APPOINTMENTS_ENABLED;
  assert.equal((await routes.POST(request(input))).status, 503);
  process.env.CONTRACTOR_CUSTOMER_APPOINTMENTS_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_CONFIRMATION_DATABASE_READY = "true";
  assert.equal((await routes.GET(calendarRequest())).status, 200);
  const from = new Date(Date.now() + 60 * 86400_000);
  const until = new Date(from.getTime() + 30 * 86400_000);
  const query = new URLSearchParams({ from: from.toISOString(), until: until.toISOString() });
  assert.equal((await routes.GET(new Request(`http://localhost/appointments?${query}`))).status, 200);
  assert.deepEqual(jobRange, { gte: from, lt: until });
  assert.deepEqual(customerRange, { gte: from, lt: until });
  assert.equal((await routes.GET(new Request("http://localhost/appointments?from=invalid&until=invalid"))).status, 400);
  assert.equal((await routes.GET(new Request(`http://localhost/appointments?from=${encodeURIComponent(from.toISOString())}`))).status, 400);
  assert.equal(selectedProjectRelation, false);
  assert.equal((await routes.POST(request({ ...input, privateProjectId: "project-1" }))).status, 503);
  process.env.CONTRACTOR_CUSTOMER_PROJECTS_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECTS_DATABASE_READY = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECT_APPOINTMENTS_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECT_APPOINTMENTS_DATABASE_READY = "true";
  assert.equal((await routes.POST(request({ ...input, customerId: "other-customer" }))).status, 404);
  assert.equal((await routes.POST(request({ ...input, officeType: "invalid" }))).status, 400);
  assert.equal((await routes.POST(request({ ...input, privateProjectId: "other-project" }))).status, 404);
  conflict = true;
  assert.equal((await routes.POST(request(input))).status, 409);
  conflict = false;
  serializableFailure = true;
  assert.equal((await routes.POST(request(input))).status, 409);
  serializableFailure = false;
  assert.equal((await routes.POST(request({ ...input, privateProjectId: "project-1" }))).status, 201);
  assert.equal((await routes.POST(request(input))).status, 409);
  const list = await (await routes.GET(calendarRequest())).json();
  assert.equal(list.appointments[0].kind, "customer");
  assert.equal(list.appointments[0].customer.name, "Customer");
  assert.deepEqual(list.appointments[0].privateProject, { id: "project-1", title: "Kitchen" });
  assert.equal(selectedProjectRelation, true);
  projectMismatch = true;
  assert.equal((await routes.GET(calendarRequest())).status, 500);
  projectMismatch = false;
  actor = "contractor-2";
  assert.equal((await individual.PATCH(request({ action: "confirm" }, "PATCH"), params)).status, 404);
  assert.equal((await individual.PATCH(request({ ...input, action: "reschedule" }, "PATCH"), params)).status, 404);
  assert.equal((await (await routes.GET(calendarRequest())).json()).appointments.length, 0);
  actor = "contractor-1";
  assert.equal((await individual.PATCH(request({ action: "confirm" }, "PATCH"), params)).status, 200);
  assert.equal((await individual.PATCH(request({ action: "confirm" }, "PATCH"), params)).status, 409);
  assert.equal((await individual.PATCH(request({ ...input, action: "reschedule", startsAt: "invalid" }, "PATCH"), params)).status, 400);
  conflict = true;
  assert.equal((await individual.PATCH(request({ ...input, action: "reschedule" }, "PATCH"), params)).status, 409);
  conflict = false;
  serializableFailure = true;
  assert.equal((await individual.PATCH(request({ ...input, action: "reschedule" }, "PATCH"), params)).status, 409);
  serializableFailure = false;
  assert.equal((await individual.PATCH(request({ ...input, action: "reschedule" }, "PATCH"), params)).status, 200);
  const rescheduled = (await (await routes.GET(calendarRequest())).json()).appointments[0];
  assert.equal(rescheduled.status, "requested");
  assert.equal(rescheduled.note, "Visit");
  assert.equal(rescheduled.privateProject.id, "project-1");
  assert.equal((await individual.PATCH(request({ action: "cancel" }, "PATCH"), params)).status, 200);
  assert.equal((await individual.PATCH(request({ ...input, action: "reschedule" }, "PATCH"), params)).status, 409);
  assert.equal(revisionUpdates, 3);
  console.log("Private customer appointment gates, ownership and conflicts passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
