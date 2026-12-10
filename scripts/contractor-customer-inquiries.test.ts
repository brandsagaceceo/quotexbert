import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { INQUIRY_CONSENT_VERSION, parseCustomerInquiry } from "../lib/contractor-crm/inquiries";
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

type Link = { tokenHash: string; contractorId: string; createdAt: Date; expiresAt: Date; consumedAt: Date | null };
const links: Link[] = [];
const customers: Array<{ contractorId: string; notes: string; source: string; inquiryConsentAt: Date; inquiryConsentVersion: string }> = [];
const notifications: Array<{ userId: string; type: string; message: string; relatedId: string }> = [];
let actor = "contractor-1";
let role = "contractor";
let active = true;
const linkStore = {
  count: async ({ where }: { where: { contractorId: string; createdAt: { gte: Date } } }) =>
    links.filter((link) => link.contractorId === where.contractorId && link.createdAt >= where.createdAt.gte).length,
  create: async ({ data }: { data: Pick<Link, "tokenHash" | "contractorId" | "expiresAt"> }) => {
    links.push({ ...data, createdAt: new Date(), consumedAt: null });
  },
  findFirst: async ({ where }: { where: { tokenHash: string; expiresAt: { gt: Date } } }) => {
    const link = links.find((item) => item.tokenHash === where.tokenHash && !item.consumedAt && item.expiresAt > where.expiresAt.gt);
    return link && active && role === "contractor" ? { contractorId: link.contractorId } : null;
  },
  updateMany: async ({ where, data }: { where: { tokenHash?: string; contractorId?: string; expiresAt: { gt: Date } }; data: { consumedAt: Date } }) => {
    const matches = links.filter((link) => (!where.tokenHash || link.tokenHash === where.tokenHash) &&
      (!where.contractorId || link.contractorId === where.contractorId) && !link.consumedAt && link.expiresAt > where.expiresAt.gt);
    matches.forEach((link) => { link.consumedAt = data.consumedAt; });
    return { count: matches.length };
  },
};
const tx = { contractorCustomerInquiryLink: linkStore, contractorCustomer: {
  create: async ({ data }: { data: { contractorId: string; notes: string; source: string; inquiryConsentAt: Date; inquiryConsentVersion: string } }) => {
    customers.push(data); return { id: `customer-${customers.length}` };
  },
}, notification: {
  create: async ({ data }: { data: { userId: string; type: string; message: string; relatedId: string } }) => { notifications.push(data); },
} };
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => ({ id: actor, role, isActive: active }) },
  contractorCustomerInquiryLink: linkStore,
  $transaction: async (run: (transaction: typeof tx) => Promise<unknown>, options: { isolationLevel: string }) => {
    assert.equal(options.isolationLevel, "Serializable");
    return run(tx);
  },
} });
const owner = require("../app/api/contractor/customer-inquiry-links/route") as typeof import("../app/api/contractor/customer-inquiry-links/route");
const inbound = require("../app/api/customer-inquiries/route") as typeof import("../app/api/customer-inquiries/route");
const request = (body: object) => new Request("http://localhost/api/customer-inquiries", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
const ownerRequest = (method: "POST" | "DELETE") => new Request("http://localhost/api/contractor/customer-inquiry-links", {
  method, headers: { "content-type": "application/json" },
});

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.CONTRACTOR_CRM_ENABLED = "true";
  process.env.CONTRACTOR_CRM_DATABASE_READY = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_CRM_PREVIEW_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_INQUIRIES_ENABLED = "true";
  process.env.CONTRACTOR_CUSTOMER_INQUIRIES_DATABASE_READY = "true";
  delete process.env.CONTRACTOR_CUSTOMER_INQUIRIES_RATE_LIMIT_READY;
  assert.equal((await owner.POST(ownerRequest("POST"))).status, 503);
  assert.equal((await inbound.POST(request({}))).status, 503);
  process.env.CONTRACTOR_CUSTOMER_INQUIRIES_RATE_LIMIT_READY = "true";
  delete process.env.CONTRACTOR_CUSTOMER_INQUIRIES_CONSENT_DATABASE_READY;
  assert.equal((await owner.POST(ownerRequest("POST"))).status, 503);
  assert.equal((await inbound.POST(request({}))).status, 503);
  process.env.CONTRACTOR_CUSTOMER_INQUIRIES_CONSENT_DATABASE_READY = "true";
  role = "homeowner";
  assert.equal((await owner.POST(ownerRequest("POST"))).status, 403);
  role = "contractor";
  assert.equal((await owner.POST(new Request("http://localhost", { method: "POST" }))).status, 415);
  const response = await owner.POST(ownerRequest("POST"));
  assert.equal(response.status, 201);
  const { token } = await response.json();
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.notEqual(links[0]?.tokenHash, token);
  const inquiry = { token, name: "Customer", email: "customer@example.test", phone: "", message: "Kitchen inquiry", website: "", consent: true, consentVersion: INQUIRY_CONSENT_VERSION };
  assert.equal(parseCustomerInquiry(inquiry)?.customer.notes, "Kitchen inquiry");
  assert.equal((await inbound.POST(request({ ...inquiry, consent: false }))).status, 400);
  assert.equal((await inbound.POST(request({ ...inquiry, consentVersion: "outdated" }))).status, 400);
  assert.equal((await inbound.POST(request({ ...inquiry, email: "" }))).status, 400);
  assert.equal((await inbound.POST(request({ ...inquiry, website: "spam" }))).status, 400);
  assert.equal((await inbound.POST(request({ ...inquiry, message: "x".repeat(16000) }))).status, 400);
  assert.equal((await inbound.POST(request({ ...inquiry, trade: "x".repeat(121) }))).status, 400);
  assert.equal((await inbound.POST(request({ ...inquiry, city: "Toronto\nOther: invalid" }))).status, 400);
  assert.equal((await inbound.POST(request({ ...inquiry, timeframe: "Immediately invented" }))).status, 400);
  active = false;
  assert.equal((await inbound.POST(request(inquiry))).status, 410);
  active = true;
  assert.equal((await inbound.POST(request({ ...inquiry, trade: " Plumbing ", city: "Toronto", timeframe: "Within a month" }))).status, 200);
  assert.equal((await inbound.POST(request(inquiry))).status, 410);
  assert.deepEqual(customers.map(({ contractorId, notes, source }) => ({ contractorId, notes, source })), [
    { contractorId: "contractor-1", notes: "Requested trade: Plumbing\nProject municipality: Toronto\nPreferred timing: Within a month\n\nInquiry:\nKitchen inquiry", source: "external" },
  ]);
  assert.equal(customers[0]?.inquiryConsentVersion, INQUIRY_CONSENT_VERSION);
  assert.ok(customers[0]?.inquiryConsentAt instanceof Date);
  assert.equal(notifications.length, 0);
  process.env.CONTRACTOR_CUSTOMER_INQUIRY_NOTIFICATIONS_ENABLED = "true";
  const notificationLink = await (await owner.POST(ownerRequest("POST"))).json();
  assert.equal((await inbound.POST(request({ ...inquiry, token: notificationLink.token }))).status, 200);
  assert.equal((await inbound.POST(request({ ...inquiry, token: notificationLink.token }))).status, 410);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0]?.userId, "contractor-1");
  assert.equal(notifications[0]?.type, "customer_inquiry_received");
  assert.equal(notifications[0]?.relatedId, "customer-2");
  assert.ok(!notifications[0]?.message.includes("Customer") && !notifications[0]?.message.includes("Kitchen"));
  assert.equal(getNotificationActionUrl({ type: "customer_inquiry_received" }), "/contractor/customers");
  const second = await (await owner.POST(ownerRequest("POST"))).json();
  const secondLink = links.find((link) => link.tokenHash === createHash("sha256").update(second.token).digest("hex"));
  assert.ok(secondLink);
  actor = "contractor-2";
  assert.equal((await owner.DELETE(ownerRequest("DELETE"))).status, 200);
  assert.equal(secondLink.consumedAt, null);
  actor = "contractor-1";
  assert.equal((await owner.DELETE(ownerRequest("DELETE"))).status, 200);
  assert.equal((await inbound.POST(request({ ...inquiry, token: second.token }))).status, 410);
  const third = await (await owner.POST(ownerRequest("POST"))).json();
  const expired = links.find((link) => link.tokenHash === createHash("sha256").update(third.token).digest("hex"));
  assert.ok(expired);
  expired.expiresAt = new Date(Date.now() - 1);
  assert.equal((await inbound.POST(request({ ...inquiry, token: third.token }))).status, 410);
  for (let i = 0; i < 6; i++) assert.equal((await owner.POST(ownerRequest("POST"))).status, 201);
  assert.equal((await owner.POST(ownerRequest("POST"))).status, 429);
  console.log("Inquiry gate, single-use, ownership, validation and link limit checks passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
