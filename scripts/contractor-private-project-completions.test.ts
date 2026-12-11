import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports; require.cache[filename] = module;
}

const project = {
  id: "project-1", homeownerId: null, status: "draft", title: "Bathroom renovation",
  category: "Bathroom", updatedAt: new Date("2026-04-02T10:00:00.000Z"),
  privateCustomer: {
    id: "customer-1", contractorId: "contractor-1", updatedAt: new Date("2026-04-02T10:00:00.000Z"),
    contractor: { role: "contractor", isActive: true },
  },
};
type Completion = {
  id: string; projectId: string; customerId: string; contractorId: string; projectLockId: string | null;
  status: string; projectVersion: Date; customerVersion: Date; completionDate: Date; contractorNotes: string;
  customerNotes: string | null; tokenHash: string | null; linkEpoch: string | null; expiresAt: Date | null;
  respondedAt: Date | null; confirmedAt: Date | null; createdAt: Date; updatedAt: Date;
};
const records: Completion[] = [];
let completionId = 0;
let contractorId = "contractor-1";

function sameDate(left: unknown, right: unknown): boolean {
  return left instanceof Date && right instanceof Date && left.getTime() === right.getTime();
}

function matches(record: Completion, where: Record<string, unknown>): boolean {
  for (const key of ["id", "projectId", "customerId", "contractorId", "projectLockId", "status", "tokenHash", "linkEpoch"] as const) {
    if (key in where && record[key] !== where[key]) return false;
  }
  for (const key of ["projectVersion", "customerVersion", "updatedAt"] as const) {
    if (key in where && !sameDate(record[key], where[key])) return false;
  }
  if ("expiresAt" in where) {
    const condition = where.expiresAt as { gt?: Date } | null;
    if (condition?.gt && (!record.expiresAt || record.expiresAt <= condition.gt)) return false;
  }
  if ("project" in where) {
    const scope = where.project as Record<string, unknown>;
    if (scope.id !== project.id || scope.homeownerId !== null || scope.status !== project.status ||
        !sameDate(scope.updatedAt, project.updatedAt)) return false;
    const customer = scope.privateCustomer as Record<string, unknown> | undefined;
    if (!customer || customer.id !== project.privateCustomer.id ||
        customer.contractorId !== project.privateCustomer.contractorId ||
        !sameDate(customer.updatedAt, project.privateCustomer.updatedAt)) return false;
    const contractor = customer.contractor as Record<string, unknown> | undefined;
    if (contractor && (contractor.role !== "contractor" || contractor.isActive !== true)) return false;
  }
  return true;
}

const completionModel = {
  findMany: async ({ where }: { where: Record<string, unknown> }) => records.filter((record) => matches(record, where)),
  findFirst: async ({ where }: { where: Record<string, unknown> }) => {
    const record = records.find((item) => matches(item, where));
    if (!record) return null;
    return { ...record, project: { title: project.title, category: project.category } };
  },
  findUnique: async ({ where }: { where: { tokenHash: string } }) =>
    records.find((record) => record.tokenHash === where.tokenHash) ?? null,
  create: async ({ data }: { data: Omit<Completion, "id" | "createdAt" | "updatedAt" | "respondedAt" | "confirmedAt" | "customerNotes"> }) => {
    const timestamp = new Date();
    const record: Completion = {
      ...data, id: `completion-${++completionId}`, customerNotes: null,
      respondedAt: null, confirmedAt: null, createdAt: timestamp, updatedAt: timestamp,
    };
    records.push(record);
    return record;
  },
  updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<Completion> }) => {
    const record = records.find((item) => matches(item, where));
    if (!record) return { count: 0 };
    Object.assign(record, data, { updatedAt: new Date() });
    return { count: 1 };
  },
};

type PrismaMock = {
  savedProject: { findFirst: (args: { where: Record<string, unknown> }) => Promise<typeof project | null> };
  contractorPrivateProjectCompletion: typeof completionModel;
  $transaction: (callback: (tx: PrismaMock) => Promise<unknown>) => Promise<unknown>;
};
const prisma: PrismaMock = {
  savedProject: {
    findFirst: async ({ where }: { where: Record<string, unknown> }) => {
      const customer = where.privateCustomer as Record<string, unknown> | undefined;
      return where.id === project.id && where.homeownerId === null &&
        (where.status === undefined || where.status === project.status) &&
        (!where.updatedAt || sameDate(where.updatedAt, project.updatedAt)) &&
        (!customer || ((!customer.id || customer.id === project.privateCustomer.id) &&
          (!customer.contractorId || customer.contractorId === contractorId) &&
          (!customer.updatedAt || sameDate(customer.updatedAt, project.privateCustomer.updatedAt))))
        ? project : null;
    },
  },
  contractorPrivateProjectCompletion: completionModel,
  $transaction: async (callback) => callback(prisma),
};

mock("@/lib/contractor-crm/server", {
  getCrmContractor: async () => ({ contractorId }),
});
mock("@/lib/prisma", { prisma });

const management = require("../app/api/contractor/projects/[id]/completion-confirmations/route") as typeof import("../app/api/contractor/projects/[id]/completion-confirmations/route");
const customerRoute = require("../app/api/customer-project-completion/route") as typeof import("../app/api/customer-project-completion/route");
const context = { params: Promise.resolve({ id: project.id }) };
const request = (body: unknown, contentType = "application/json") => new Request("https://example.test/api", {
  method: "POST", headers: { "content-type": contentType }, body: JSON.stringify(body),
});
const epoch = "6a04ff32-f8b9-4c8f-a835-7f33d6751a72";
const date = new Date().toISOString().slice(0, 10);

function enable() {
  Object.assign(process.env, {
    VERCEL_ENV: "production",
    CONTRACTOR_CRM_ENABLED: "true",
    CONTRACTOR_CRM_DATABASE_READY: "true",
    CONTRACTOR_CUSTOMER_PROJECTS_ENABLED: "true",
    CONTRACTOR_CUSTOMER_PROJECTS_DATABASE_READY: "true",
    CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_ENABLED: "true",
    CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_DATABASE_READY: "true",
    CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_RATE_LIMIT_READY: "true",
    CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_LINK_EPOCH: epoch,
  });
}

async function postCustomer(token: string, action: string, customerNotes?: string) {
  return customerRoute.POST(request({ token, action, ...(customerNotes !== undefined ? { customerNotes } : {}) }));
}

async function main() {
  delete process.env.CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_ENABLED;
  assert.equal((await management.GET(new Request("https://example.test"), context)).status, 503);
  assert.equal((await customerRoute.POST(request({ action: "preview", token: "A".repeat(43) }))).status, 503);

  enable();
  delete process.env.CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_RATE_LIMIT_READY;
  assert.equal((await management.GET(new Request("https://example.test"), context)).status, 503);
  process.env.CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_RATE_LIMIT_READY = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_LINK_EPOCH = "not-a-uuid";
  assert.equal((await management.GET(new Request("https://example.test"), context)).status, 503);
  process.env.CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_LINK_EPOCH = epoch;
  assert.equal((await customerRoute.POST(request({ action: "preview", token: "A".repeat(43) }, "text/plain"))).status, 415);
  assert.equal((await management.POST(request({ completionDate: "2026-02-31", contractorNotes: "" }), context)).status, 400);
  assert.equal((await management.POST(request({ completionDate: "2999-01-01", contractorNotes: "" }), context)).status, 400);

  let response: Response = await management.POST(request({ completionDate: date, contractorNotes: "Final walkthrough complete." }), context);
  assert.equal(response.status, 201);
  let issued = await response.json();
  assert.match(issued.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(records[0]?.tokenHash === issued.token, false);

  response = await management.POST(request({ completionDate: date, contractorNotes: "" }), context);
  assert.equal(response.status, 409, "second outstanding request is blocked");

  response = await customerRoute.POST(request({ action: "preview", token: issued.token }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).project.title, project.title);

  response = await postCustomer(issued.token, "request_changes");
  assert.equal(response.status, 400, "deficiency notes are required");
  response = await postCustomer(issued.token, "request_changes", "The vanity trim is unfinished.");
  assert.equal(response.status, 200);
  assert.equal(records[0]?.status, "changes_requested");
  assert.equal(records[0]?.customerNotes, "The vanity trim is unfinished.");
  assert.equal(records[0]?.tokenHash, null, "customer response consumes the link");
  assert.equal((await postCustomer(issued.token, "confirm")).status, 410, "link cannot be reused");

  response = await management.POST(request({ completionDate: date, contractorNotes: "" }), context);
  assert.equal(response.status, 201);
  issued = await response.json();
  const expiringRecord = records[1];
  assert.ok(expiringRecord);
  if (expiringRecord) expiringRecord.expiresAt = new Date(Date.now() - 1000);
  assert.equal((await postCustomer(issued.token, "preview")).status, 410, "expired link is rejected");
  response = await management.POST(request({ completionId: expiringRecord?.id }), context);
  assert.equal(response.status, 200, "expired pending request can receive a fresh link");
  issued = await response.json();
  response = await management.DELETE(request({ completionId: expiringRecord?.id }), context);
  assert.equal(response.status, 200);
  assert.equal(expiringRecord?.status, "withdrawn");
  assert.equal((await postCustomer(issued.token, "confirm")).status, 410, "withdrawal revokes the link");

  response = await management.POST(request({ completionDate: date, contractorNotes: "" }), context);
  assert.equal(response.status, 201);
  issued = await response.json();
  const projectChangedRecord = records[2];
  assert.ok(projectChangedRecord);
  project.updatedAt = new Date(project.updatedAt.getTime() + 1000);
  assert.equal((await postCustomer(issued.token, "preview")).status, 410, "project edits invalidate links");
  response = await management.DELETE(request({ completionId: projectChangedRecord?.id }), context);
  assert.equal(response.status, 200);

  response = await management.POST(request({ completionDate: date, contractorNotes: "" }), context);
  assert.equal(response.status, 201);
  issued = await response.json();
  const customerChangedRecord = records[3];
  assert.ok(customerChangedRecord);
  project.privateCustomer.updatedAt = new Date(project.privateCustomer.updatedAt.getTime() + 1000);
  assert.equal((await postCustomer(issued.token, "preview")).status, 410, "customer edits invalidate links");
  response = await management.DELETE(request({ completionId: customerChangedRecord?.id }), context);
  assert.equal(response.status, 200);

  response = await management.POST(request({ completionDate: date, contractorNotes: "Trim fixed." }), context);
  assert.equal(response.status, 201);
  issued = await response.json();
  const confirmedRecord = records[4];
  assert.ok(confirmedRecord);
  response = await postCustomer(issued.token, "confirm");
  assert.equal(response.status, 200);
  assert.equal(confirmedRecord?.status, "confirmed");
  assert.ok(confirmedRecord?.confirmedAt);
  assert.equal(confirmedRecord?.projectLockId, project.id);
  assert.equal((await management.POST(request({ completionDate: date, contractorNotes: "" }), context)).status, 409, "a confirmed project cannot be requested again");
  assert.equal((await postCustomer(issued.token, "confirm")).status, 410);

  contractorId = "different-contractor";
  assert.equal((await management.GET(new Request("https://example.test"), context)).status, 404, "another contractor cannot read history");
  contractorId = "contractor-1";
  console.log("Private project completion ownership, gating, duplicate prevention, revision notes, date validation, version invalidation, expiry, revocation and single-use checks passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
