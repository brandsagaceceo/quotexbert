import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename; module.loaded = true; module.exports = exports; require.cache[filename] = module;
}

const contractorId = "contractor-1";
const customerId = "customer-1";
const projectId = "private-project-1";
let currentContractorId = contractorId;
let project = {
  id: projectId, title: "Kitchen renovation", status: "draft", homeownerId: null as string | null,
  updatedAt: new Date("2026-03-01T12:00:00Z"),
  privateCustomer: { id: customerId, contractorId, updatedAt: new Date("2026-03-01T12:00:00Z") },
};
type MockOrder = {
  id: string; jobId: null; privateProjectId: string; customerId: string; homeownerId: null;
  contractorId: string; jobVersion: null; projectVersion: Date; customerVersion: Date;
  requestedById: string; requestedByRole: string; title: string; scope: string; scheduleImpact: string;
  amountDeltaCents: number | null; materialsDeltaCents: number | null; labourDeltaCents: number | null;
  timelineDeltaDays: number | null; status: string; respondedById: string | null; respondedAt: Date | null;
  customerReviewTokenHash: string | null; customerReviewExpiresAt: Date | null; customerReviewEpoch: string | null;
  createdAt: Date; updatedAt: Date;
};
const orders: MockOrder[] = [];
let projectLookups = 0;
let approvedAmount = 45000;
let unpricedApprovedCount = 1;
let aggregateQueries = 0;
const sameDate = (left: Date | null | undefined, right: Date | null | undefined) =>
  left?.getTime() === right?.getTime();
function matches(order: MockOrder, where: Record<string, unknown>) {
  for (const key of ["id", "privateProjectId", "customerId", "contractorId", "status"] as const) {
    const value = where[key];
    if (typeof value === "string" && order[key] !== value) return false;
  }
  for (const key of ["projectVersion", "customerVersion", "updatedAt"] as const) {
    const value = where[key];
    if (value instanceof Date && !sameDate(order[key], value)) return false;
  }
  if ("customerReviewTokenHash" in where) {
    const value = where.customerReviewTokenHash;
    if (value === null && order.customerReviewTokenHash !== null) return false;
    if (typeof value === "string" && order.customerReviewTokenHash !== value) return false;
    if (value && typeof value === "object" && "not" in value && (value as { not: unknown }).not === null && order.customerReviewTokenHash === null) return false;
  }
  const projectFilter = where.privateProject;
  if (projectFilter && typeof projectFilter === "object") {
    const filter = projectFilter as Record<string, unknown>;
    if (filter.id && filter.id !== project.id) return false;
    if (filter.homeownerId === null && project.homeownerId !== null) return false;
    if (filter.status && filter.status !== project.status) return false;
    if (filter.updatedAt instanceof Date && !sameDate(project.updatedAt, filter.updatedAt)) return false;
    const customerFilter = filter.privateCustomer;
    if (customerFilter && typeof customerFilter === "object") {
      const customer = customerFilter as Record<string, unknown>;
      if (customer.id && customer.id !== project.privateCustomer.id) return false;
      if (customer.contractorId && customer.contractorId !== project.privateCustomer.contractorId) return false;
      if (customer.updatedAt instanceof Date && !sameDate(project.privateCustomer.updatedAt, customer.updatedAt)) return false;
    }
  }
  return true;
}

mock("@/lib/contractor-crm/server", { getCrmContractor: async () => ({ contractorId: currentContractorId }) });
const prismaMock = {
  savedProject: {
    findFirst: async ({ where }: { where: { id: string; privateCustomer: { contractorId: string } } }) => {
      projectLookups++;
      return where.id === project.id && where.privateCustomer.contractorId === project.privateCustomer.contractorId
        && project.privateCustomer.contractorId === currentContractorId ? project : null;
    },
  },
  jobChangeOrder: {
    findFirst: async ({ where }: { where: Record<string, unknown> }) => orders.find((order) => matches(order, where)) ?? null,
    findMany: async ({ where }: { where: Record<string, unknown> }) => orders.filter((order) => matches(order, where)),
    create: async ({ data }: { data: Omit<MockOrder, "id" | "status" | "respondedById" | "respondedAt" | "customerReviewTokenHash" | "customerReviewExpiresAt" | "customerReviewEpoch" | "createdAt" | "updatedAt"> }) => {
      const order: MockOrder = {
        ...data, id: `order-${orders.length + 1}`, status: "pending", respondedById: null, respondedAt: null,
        customerReviewTokenHash: null, customerReviewExpiresAt: null, customerReviewEpoch: null,
        createdAt: new Date(), updatedAt: new Date(),
      };
      orders.push(order);
      return { id: order.id };
    },
    findUnique: async ({ where }: { where: { customerReviewTokenHash: string } }) => {
      const order = orders.find((item) => item.customerReviewTokenHash === where.customerReviewTokenHash);
      return order ? { ...order, privateProject: project } : null;
    },
    aggregate: async () => { aggregateQueries++; return { _sum: { amountDeltaCents: approvedAmount } }; },
    count: async () => unpricedApprovedCount,
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const order = orders.find((item) => matches(item, where));
      if (!order) return { count: 0 };
      Object.assign(order, data, { updatedAt: new Date(order.updatedAt.getTime() + 1) });
      return { count: 1 };
    },
  },
  $transaction: async (queries: Array<Promise<unknown>>) => Promise.all(queries),
};
mock("@/lib/prisma", { prisma: prismaMock });
mock("@/lib/contractor-finances/entries", {
  loadFinancialEntries: async () => ({
    entries: [], totals: [{ basis: "actual", category: "revenue", amountCents: 12000 }], hasMore: false,
  }),
});
mock("@/lib/contractor-finances/receipts", {
  isReceiptRemovalEnabled: () => false,
});
mock("@/lib/contractor-finances/receipt-ai", {
  isReceiptAiEnabled: () => false, isReceiptAiRecoveryEnabled: () => false,
});
mock("@/lib/contractor-finances/policy", { parseFinancialEntry: () => null });
mock("@/lib/contractor-finances/server", {
  arePrivateProjectReceiptsEnabled: () => false,
  getFinancialProject: async () => ({
    contractorId: currentContractorId,
    project: { id: projectId, title: project.title, contractorQuotedValueCents: 100000 },
  }),
  readFinancialBody: async () => null,
});

const route = require("../app/api/contractor/projects/[id]/change-orders/route") as typeof import("../app/api/contractor/projects/[id]/change-orders/route");
const linkRoute = require("../app/api/contractor/projects/[id]/change-orders/[orderId]/review-link/route") as typeof import("../app/api/contractor/projects/[id]/change-orders/[orderId]/review-link/route");
const customerRoute = require("../app/api/customer-project-change-order/route") as typeof import("../app/api/customer-project-change-order/route");
const financeRoute = require("../app/api/contractor/projects/[id]/finances/route") as typeof import("../app/api/contractor/projects/[id]/finances/route");
const projectContext = { params: Promise.resolve({ id: projectId }) };
const financeContext = { params: Promise.resolve({ id: projectId }) };
const request = (method: string, body?: unknown, url = "http://localhost/api/contractor/projects/private-project-1/change-orders") =>
  new Request(url, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
const customerRequest = (token: string, action: string) =>
  request("POST", { token, action }, "http://localhost/api/customer-project-change-order");
const fields = {
  title: "Extra tile work", scope: "Replace the damaged tile section.", scheduleImpact: "Add one work day.",
  amountDeltaCents: 25000, materialsDeltaCents: 9000, labourDeltaCents: 6000, timelineDeltaDays: 1,
};

async function main() {
  const enabled = [
    "CONTRACTOR_CRM_ENABLED", "CONTRACTOR_CRM_DATABASE_READY", "CONTRACTOR_CUSTOMER_PROJECTS_ENABLED",
    "CONTRACTOR_CUSTOMER_PROJECTS_DATABASE_READY", "JOB_CHANGE_ORDERS_ENABLED", "JOB_CHANGE_ORDERS_DATABASE_READY",
    "CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_ENABLED", "CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_DATABASE_READY",
    "CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_RATE_LIMIT_READY", "CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_LINK_EPOCH",
    "VERCEL_ENV",
  ] as const;
  for (const name of enabled) delete process.env[name];
  assert.equal((await route.GET(request("GET"), projectContext)).status, 503);
  assert.equal(projectLookups, 0, "disabled feature must not query private projects");

  process.env.CONTRACTOR_CRM_ENABLED = "true";
  process.env.CONTRACTOR_CRM_DATABASE_READY = "true";
  process.env.VERCEL_ENV = "production";
  process.env.CONTRACTOR_CUSTOMER_PROJECTS_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECTS_DATABASE_READY = "true";
  process.env.JOB_CHANGE_ORDERS_ENABLED = "true";
  process.env.JOB_CHANGE_ORDERS_DATABASE_READY = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_DATABASE_READY = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_RATE_LIMIT_READY = "true";
  process.env.CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_LINK_EPOCH = "123e4567-e89b-42d3-a456-426614174000";

  process.env.CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_RATE_LIMIT_READY = "false";
  const baselineFinance = await financeRoute.GET(request("GET"), financeContext);
  assert.equal(baselineFinance.status, 200);
  const baselineFinanceData = await baselineFinance.json();
  assert.equal(baselineFinanceData.approvedPriceAdjustmentCents, 0);
  assert.equal(aggregateQueries, 0, "finance remains compatible while private change orders are disabled");
  process.env.CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_RATE_LIMIT_READY = "true";
  const financeResponse = await financeRoute.GET(request("GET"), financeContext);
  assert.equal(financeResponse.status, 200);
  const financeData = await financeResponse.json();
  assert.equal(financeData.quotedValueCents, 100000);
  assert.equal(financeData.approvedPriceAdjustmentCents, 45000);
  assert.equal(financeData.unpricedApprovedChangeOrders, 1);
  assert.equal(financeData.totals[0].amountCents, 12000, "approved values remain distinct from actual received revenue");
  assert.equal(aggregateQueries, 1);

  process.env.CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_RATE_LIMIT_READY = "false";
  assert.equal((await route.GET(request("GET"), projectContext)).status, 503);
  process.env.CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_RATE_LIMIT_READY = "true";
  currentContractorId = "other-contractor";
  assert.equal((await route.GET(request("GET"), projectContext)).status, 404);
  currentContractorId = contractorId;

  assert.equal((await route.POST(request("POST", { ...fields, materialsDeltaCents: -1 }), projectContext)).status, 400);
  assert.equal((await route.POST(request("POST", { ...fields, timelineDeltaDays: 3651 }), projectContext)).status, 400);
  const created = await route.POST(request("POST", fields), projectContext);
  assert.equal(created.status, 201);
  assert.deepEqual(orders[0] && {
    projectId: orders[0].privateProjectId, customerId: orders[0].customerId,
    amount: orders[0].amountDeltaCents, materials: orders[0].materialsDeltaCents,
    labour: orders[0].labourDeltaCents, days: orders[0].timelineDeltaDays,
  }, { projectId, customerId, amount: 25000, materials: 9000, labour: 6000, days: 1 });
  const listed = await route.GET(request("GET"), projectContext);
  assert.equal(listed.headers.get("cache-control"), "private, no-store");
  assert.equal((await listed.json()).orders[0].canCreateCustomerReviewLink, true);

  const orderContext = { params: Promise.resolve({ id: projectId, orderId: orders[0]!.id }) };
  const issued = await linkRoute.POST(request("POST"), orderContext);
  assert.equal(issued.status, 200);
  const firstLink = await issued.json() as { token: string; expiresAt: string };
  assert.match(firstLink.token, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(Date.parse(firstLink.expiresAt) > Date.now());
  assert.equal((await linkRoute.POST(request("POST"), orderContext)).status, 409, "active duplicate links are blocked");
  const active = await route.GET(request("GET"), projectContext);
  assert.equal((await active.json()).orders[0].customerReviewLinkActive, true);
  const preview = await customerRoute.POST(customerRequest(firstLink.token, "preview"));
  assert.equal(preview.status, 200);
  assert.deepEqual((await preview.json()).order, {
    title: fields.title, scope: fields.scope, scheduleImpact: fields.scheduleImpact,
    amountDeltaCents: fields.amountDeltaCents, materialsDeltaCents: fields.materialsDeltaCents,
    labourDeltaCents: fields.labourDeltaCents, timelineDeltaDays: fields.timelineDeltaDays,
  });
  const approved = await customerRoute.POST(customerRequest(firstLink.token, "approve"));
  assert.equal(approved.status, 200);
  assert.equal(orders[0]!.status, "approved");
  assert.equal(orders[0]!.respondedById, null, "bearer link does not assert customer identity");
  assert.ok(orders[0]!.respondedAt);
  assert.equal(orders[0]!.customerReviewTokenHash, null, "approval consumes the link");
  assert.equal((await customerRoute.POST(customerRequest(firstLink.token, "reject"))).status, 410, "the approval token is one-use");

  const second = await route.POST(request("POST", { ...fields, title: "Cabinet adjustment" }), projectContext);
  assert.equal(second.status, 201);
  const secondContext = { params: Promise.resolve({ id: projectId, orderId: orders[1]!.id }) };
  const secondLink = await (await linkRoute.POST(request("POST"), secondContext)).json() as { token: string };
  assert.equal((await linkRoute.DELETE(request("DELETE"), secondContext)).status, 200);
  assert.equal((await customerRoute.POST(customerRequest(secondLink.token, "preview"))).status, 410, "revoked links cannot preview");
  assert.equal((await linkRoute.DELETE(request("DELETE"), secondContext)).status, 409, "revocation is explicit and one-time");

  const third = await route.POST(request("POST", { ...fields, title: "Lighting adjustment" }), projectContext);
  assert.equal(third.status, 201);
  const thirdContext = { params: Promise.resolve({ id: projectId, orderId: orders[2]!.id }) };
  const thirdLink = await (await linkRoute.POST(request("POST"), thirdContext)).json() as { token: string };
  project.updatedAt = new Date(project.updatedAt.getTime() + 1000);
  assert.equal((await customerRoute.POST(customerRequest(thirdLink.token, "preview"))).status, 410, "project edits invalidate links");
  assert.equal((await linkRoute.POST(request("POST"), thirdContext)).status, 409, "stale requests cannot be re-shared");

  const fourth = await route.POST(request("POST", { ...fields, title: "Paint adjustment" }), projectContext);
  assert.equal(fourth.status, 201);
  const fourthContext = { params: Promise.resolve({ id: projectId, orderId: orders[3]!.id }) };
  const fourthLink = await (await linkRoute.POST(request("POST"), fourthContext)).json() as { token: string };
  project.privateCustomer.updatedAt = new Date(project.privateCustomer.updatedAt.getTime() + 1000);
  assert.equal((await customerRoute.POST(customerRequest(fourthLink.token, "preview"))).status, 410, "customer edits invalidate links");

  const fifth = await route.POST(request("POST", { ...fields, title: "Flooring adjustment" }), projectContext);
  assert.equal(fifth.status, 201);
  const fifthContext = { params: Promise.resolve({ id: projectId, orderId: orders[4]!.id }) };
  const fifthLink = await (await linkRoute.POST(request("POST"), fifthContext)).json() as { token: string };
  orders[4]!.customerReviewExpiresAt = new Date(Date.now() - 1000);
  assert.equal((await customerRoute.POST(customerRequest(fifthLink.token, "preview"))).status, 410, "expired links cannot be used");
  const replacementLink = await linkRoute.POST(request("POST"), fifthContext);
  assert.equal(replacementLink.status, 200, "expired review links can be replaced");
  const replacement = await replacementLink.json() as { token: string };
  process.env.CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_LINK_EPOCH = "223e4567-e89b-42d3-a456-426614174000";
  assert.equal((await customerRoute.POST(customerRequest(replacement.token, "preview"))).status, 410, "rotating the link epoch invalidates prior tokens");
  process.env.CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_LINK_EPOCH = "123e4567-e89b-42d3-a456-426614174000";
  const sixth = await route.POST(request("POST", { ...fields, title: "Countertop adjustment" }), projectContext);
  assert.equal(sixth.status, 201);
  const sixthContext = { params: Promise.resolve({ id: projectId, orderId: orders[5]!.id }) };
  const sixthLink = await (await linkRoute.POST(request("POST"), sixthContext)).json() as { token: string };
  assert.equal((await customerRoute.POST(customerRequest(sixthLink.token, "reject"))).status, 200);
  assert.equal(orders[5]!.status, "rejected");
  assert.ok(orders[5]!.respondedAt);
  assert.equal(orders[5]!.customerReviewTokenHash, null, "rejection also consumes the link");
  approvedAmount = Number.MAX_SAFE_INTEGER + 1;
  const loggedErrors: unknown[][] = [];
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => { loggedErrors.push(args); };
  let unsafeFinanceResponse: Response;
  try { unsafeFinanceResponse = await financeRoute.GET(request("GET"), financeContext); }
  finally { console.error = originalConsoleError; }
  assert.equal(unsafeFinanceResponse!.status, 500, "unsafe aggregate totals fail explicitly");
  assert.equal(loggedErrors[0]?.[0], "[PRIVATE PROJECT FINANCES] Failed to load");
  project.status = "archived";
  assert.equal((await route.POST(request("POST", fields), projectContext)).status, 409);

  console.log("Private project change-order ownership, versioning, link lifecycle, single-use review and archived-project safeguards passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
