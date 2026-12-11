import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

type Confirmation = {
  milestoneId: string;
  contractorId: string;
  customerId: string;
  milestoneVersion: Date;
  projectVersion: Date;
  customerVersion: Date;
  linkEpoch: string;
  tokenHash: string | null;
  expiresAt: Date;
  confirmedAt: Date | null;
};
type MilestoneWhere = {
  id?: string;
  status?: string;
  updatedAt?: Date;
  project?: {
    id?: string;
    homeownerId?: null;
    updatedAt?: Date;
    privateCustomer?: {
      id?: string;
      contractorId?: string;
      updatedAt?: Date;
      contractor?: { role?: string; isActive?: boolean };
    };
  };
};

let actorId = "contractor-1";
let milestoneVersion = new Date("2026-12-10T12:00:00.000Z");
let projectVersion = new Date("2026-12-10T12:01:00.000Z");
let customerVersion = new Date("2026-12-10T12:02:00.000Z");
let databaseReads = 0;
const projectOwnerId = "contractor-1";
const records = new Map<string, Confirmation>();

function milestoneMatches(where: MilestoneWhere) {
  if ((where.id && where.id !== "milestone-1") ||
      (where.status && where.status !== "completed") ||
      (where.updatedAt && where.updatedAt.getTime() !== milestoneVersion.getTime())) return false;
  const project = where.project;
  if (!project) return true;
  if ((project.id && project.id !== "project-1") ||
      (project.homeownerId !== undefined && project.homeownerId !== null) ||
      (project.updatedAt && project.updatedAt.getTime() !== projectVersion.getTime())) {
    return false;
  }
  const customer = project.privateCustomer;
  if (!customer) return true;
  if ((customer.id && customer.id !== "customer-1") ||
      (customer.contractorId && customer.contractorId !== projectOwnerId) ||
      (customer.updatedAt && customer.updatedAt.getTime() !== customerVersion.getTime()) ||
      (customer.contractor?.role && customer.contractor.role !== "contractor") ||
      (customer.contractor?.isActive !== undefined && !customer.contractor.isActive)) return false;
  return true;
}

const transactionClient = {
  savedProjectMilestone: {
    findFirst: async ({ where, select }: { where: MilestoneWhere; select?: { project?: unknown } }) => {
      databaseReads++;
      if (!milestoneMatches(where)) return null;
      if (select?.project) {
        return {
          updatedAt: milestoneVersion,
          project: {
            updatedAt: projectVersion,
            privateCustomer: { id: "customer-1", updatedAt: customerVersion },
          },
        };
      }
      return { title: "Kitchen tiling", plannedDate: "2026-12-12" };
    },
  },
  contractorPrivateMilestoneConfirmation: {
    findUnique: async ({ where }: { where: { milestoneId?: string; tokenHash?: string } }) => {
      if (where.milestoneId) return records.get(where.milestoneId) ?? null;
      return [...records.values()].find((record) => record.tokenHash === where.tokenHash) ?? null;
    },
    upsert: async ({ where, create, update }: {
      where: { milestoneId: string };
      create: Record<string, unknown>;
      update: Record<string, unknown>;
    }) => {
      const current = records.get(where.milestoneId);
      if (current) Object.assign(current, update);
      else records.set(where.milestoneId, {
        milestoneId: where.milestoneId,
        contractorId: String(create.contractorId),
        customerId: String(create.customerId),
        milestoneVersion: create.milestoneVersion as Date,
        projectVersion: create.projectVersion as Date,
        customerVersion: create.customerVersion as Date,
        linkEpoch: String(create.linkEpoch),
        tokenHash: String(create.tokenHash),
        expiresAt: create.expiresAt as Date,
        confirmedAt: null,
      });
      return {};
    },
    updateMany: async ({ where, data }: {
      where: {
        tokenHash: string;
        milestoneId: string;
        confirmedAt: null;
        expiresAt: { gt: Date };
        linkEpoch: string;
        milestoneVersion: Date;
        projectVersion: Date;
        customerVersion: Date;
        contractorId: string;
        customerId: string;
        milestone: MilestoneWhere;
      };
      data: { confirmedAt: Date; tokenHash: null };
    }) => {
      const current = records.get(where.milestoneId);
      if (!current || current.tokenHash !== where.tokenHash || current.confirmedAt ||
          current.expiresAt <= where.expiresAt.gt || current.linkEpoch !== where.linkEpoch ||
          current.milestoneVersion.getTime() !== where.milestoneVersion.getTime() ||
          current.projectVersion.getTime() !== where.projectVersion.getTime() ||
          current.customerVersion.getTime() !== where.customerVersion.getTime() ||
          current.contractorId !== where.contractorId || current.customerId !== where.customerId ||
          !milestoneMatches(where.milestone)) return { count: 0 };
      Object.assign(current, data);
      return { count: 1 };
    },
    deleteMany: async ({ where }: {
      where: {
        milestoneId: string;
        contractorId: string;
        milestone: { project: { id: string; homeownerId: null; privateCustomer: { contractorId: string } } };
      };
    }) => {
      const current = records.get(where.milestoneId);
      if (!current || current.contractorId !== where.contractorId || where.contractorId !== actorId ||
          where.milestone.project.id !== "project-1" ||
          where.milestone.project.privateCustomer.contractorId !== actorId) return { count: 0 };
      records.delete(where.milestoneId);
      return { count: 1 };
    },
  },
};

let transactionTail = Promise.resolve();
const prisma = {
  ...transactionClient,
  $transaction: async (run: (tx: typeof transactionClient) => Promise<unknown>, options?: { isolationLevel?: unknown }) => {
    assert.ok(options?.isolationLevel, "link creation must use serializable isolation");
    const previous = transactionTail;
    let release!: () => void;
    transactionTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try { return await run(transactionClient); }
    finally { release(); }
  },
};

mock("@/lib/prisma", { prisma });
mock("@/lib/contractor-crm/server", { getCrmContractor: async () => ({ contractorId: actorId }) });
const createRoute = require("../app/api/contractor/projects/[id]/milestone-confirmations/route") as typeof import("../app/api/contractor/projects/[id]/milestone-confirmations/route");
const customerRoute = require("../app/api/customer-milestone-confirmation/route") as typeof import("../app/api/customer-milestone-confirmation/route");
const params = { params: Promise.resolve({ id: "project-1" }) };
const linkRequest = () => new Request("http://localhost", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ milestoneId: "milestone-1" }),
});
const customerRequest = (token: string, action: "preview" | "confirm") => new Request("http://localhost", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ token, action }),
});
const deleteRequest = () => new Request("http://localhost", {
  method: "DELETE",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ milestoneId: "milestone-1" }),
});

function enableFeature() {
  Object.assign(process.env, {
    QUOTEXBERT_PREVIEW_ISOLATED: "true",
    CONTRACTOR_CRM_ENABLED: "true",
    CONTRACTOR_CRM_DATABASE_READY: "true",
    CONTRACTOR_CRM_PREVIEW_ENABLED: "true",
    CONTRACTOR_CUSTOMER_PROJECTS_ENABLED: "true",
    CONTRACTOR_CUSTOMER_PROJECTS_DATABASE_READY: "true",
    CONTRACTOR_CUSTOMER_PROJECT_MILESTONES_ENABLED: "true",
    SAVED_PROJECT_MILESTONES_DATABASE_READY: "true",
    CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_ENABLED: "true",
    CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_DATABASE_READY: "true",
    CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_RATE_LIMIT_READY: "true",
    CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_LINK_EPOCH: "a1b2c3d4-e5f6-4a1b-8c3d-4e5f6a7b8c9d",
  });
}

async function createLink() {
  return createRoute.POST(linkRequest(), params);
}

async function main() {
  for (const key of [
    "CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_ENABLED",
    "CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_DATABASE_READY",
    "CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_RATE_LIMIT_READY",
    "CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_LINK_EPOCH",
  ]) delete process.env[key];
  const readsBeforeDisabledRequest = databaseReads;
  assert.equal((await createLink()).status, 503);
  assert.equal(databaseReads, readsBeforeDisabledRequest);

  enableFeature();
  delete process.env.CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_RATE_LIMIT_READY;
  assert.equal((await createLink()).status, 503);
  enableFeature();

  actorId = "different-contractor";
  assert.equal((await createLink()).status, 404);
  assert.equal(records.size, 0);
  actorId = "contractor-1";

  const duplicateCreations = await Promise.all([createLink(), createLink()]);
  assert.deepEqual(duplicateCreations.map((response) => response.status).sort(), [200, 409]);
  const createdResponse = duplicateCreations.find((response) => response.status === 200);
  assert.ok(createdResponse);
  const created = await createdResponse.json();
  assert.equal(typeof created.token, "string");
  assert.equal("tokenHash" in created, false);
  assert.ok(Date.parse(created.expiresAt) > Date.now());
  const firstToken = created.token as string;
  const firstRecord = records.get("milestone-1");
  assert.ok(firstRecord?.tokenHash);
  assert.notEqual(firstRecord.tokenHash, firstToken);

  assert.equal((await customerRoute.POST(customerRequest(firstToken, "preview"))).status, 200);
  assert.equal((await createLink()).status, 409);
  assert.equal(records.get("milestone-1")?.tokenHash, firstRecord.tokenHash);

  const confirmationAttempts = await Promise.all([
    customerRoute.POST(customerRequest(firstToken, "confirm")),
    customerRoute.POST(customerRequest(firstToken, "confirm")),
  ]);
  assert.deepEqual(confirmationAttempts.map((response) => response.status).sort(), [200, 410]);
  assert.equal(records.get("milestone-1")?.tokenHash, null);
  assert.equal((await customerRoute.POST(customerRequest(firstToken, "confirm"))).status, 410);
  assert.equal((await createLink()).status, 409);

  actorId = "different-contractor";
  assert.equal((await createRoute.DELETE(deleteRequest(), params)).status, 404);
  actorId = "contractor-1";
  assert.equal((await createRoute.DELETE(deleteRequest(), params)).status, 200);
  assert.equal((await customerRoute.POST(customerRequest(firstToken, "preview"))).status, 410);

  const expiringResponse = await createLink();
  assert.equal(expiringResponse.status, 200);
  const expiringToken = (await expiringResponse.json()).token as string;
  const expiringRecord = records.get("milestone-1");
  assert.ok(expiringRecord);
  expiringRecord.expiresAt = new Date(Date.now() - 1);
  assert.equal((await customerRoute.POST(customerRequest(expiringToken, "preview"))).status, 410);
  const replacementResponse = await createLink();
  assert.equal(replacementResponse.status, 200);
  const replacementToken = (await replacementResponse.json()).token as string;
  assert.equal((await customerRoute.POST(customerRequest(expiringToken, "preview"))).status, 410);

  actorId = "different-contractor";
  assert.equal((await createRoute.DELETE(deleteRequest(), params)).status, 404);
  actorId = "contractor-1";
  assert.equal((await createRoute.DELETE(deleteRequest(), params)).status, 200);
  assert.equal((await customerRoute.POST(customerRequest(replacementToken, "preview"))).status, 410);

  const activeTokenResponse = await createLink();
  assert.equal(activeTokenResponse.status, 200);
  const activeToken = (await activeTokenResponse.json()).token as string;
  delete process.env.CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_ENABLED;
  assert.equal((await customerRoute.POST(customerRequest(activeToken, "preview"))).status, 503);
  process.env.CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_ENABLED = "true";
  process.env.CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_LINK_EPOCH = "b1c2d3e4-f5a6-4b1c-9d3e-5f6a7b8c9d0e";
  assert.equal((await customerRoute.POST(customerRequest(activeToken, "preview"))).status, 410);
  const epochReplacementResponse = await createLink();
  assert.equal(epochReplacementResponse.status, 200);
  const epochReplacementToken = (await epochReplacementResponse.json()).token as string;
  assert.equal((await customerRoute.POST(customerRequest(replacementToken, "confirm"))).status, 410);

  milestoneVersion = new Date(milestoneVersion.getTime() + 1);
  assert.equal((await customerRoute.POST(customerRequest(epochReplacementToken, "preview"))).status, 410);
  assert.equal((await createLink()).status, 200);

  const page = readFileSync(join(process.cwd(), "app/customer-milestone-confirmation/page.tsx"), "utf8");
  const routeLayout = readFileSync(join(process.cwd(), "app/customer-milestone-confirmation/layout.tsx"), "utf8");
  const layout = readFileSync(join(process.cwd(), "app/layout.tsx"), "utf8");
  const middleware = readFileSync(join(process.cwd(), "middleware.ts"), "utf8");
  assert.match(page, /initialToken\.current === null/);
  assert.match(page, /window\.history\.replaceState/);
  assert.match(routeLayout, /index: false, follow: false/);
  assert.match(layout, /isSensitiveCustomerReview \? children/);
  assert.match(layout, /!isSensitiveCustomerReview/);
  assert.match(middleware, /x-qx-sensitive-customer-review/);
  assert.match(middleware, /Referrer-Policy", "no-referrer"/);

  console.log("Confirmation link ownership, readiness gates, duplicate creation, expiry, revocation, epoch invalidation, stale versions, one-use confirms and Strict Mode token handling passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
