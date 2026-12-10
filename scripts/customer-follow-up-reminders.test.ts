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

const now = new Date("2026-03-10T12:00:00.000Z");
const row = { id: "customer", contractorId: "contractor", status: "active", nextFollowUpAt: new Date("2026-03-10T10:00:00.000Z"), followUpRemindedFor: null as Date | null };
let notifications = 0;
let failNotification = false;
let changeBeforeClaim = false;
let activeContractor = true;
const tx = {
  contractorCustomer: { updateMany: async ({ where, data }: { where: { id: string; contractorId: string; nextFollowUpAt: Date; contractor: { role: string; isActive: boolean } }; data: { followUpRemindedFor: Date } }) => {
    assert.deepEqual(where.contractor, { role: "contractor", isActive: true });
    if (changeBeforeClaim) row.nextFollowUpAt = new Date(now.getTime() + 60_000);
    if (!activeContractor || !["new", "active"].includes(row.status) || row.id !== where.id || row.contractorId !== where.contractorId ||
      +row.nextFollowUpAt !== +where.nextFollowUpAt || (row.followUpRemindedFor && +row.followUpRemindedFor === +where.nextFollowUpAt)) return { count: 0 };
    row.followUpRemindedFor = data.followUpRemindedFor;
    return { count: 1 };
  } },
  notification: { create: async ({ data }: { data: { userId: string; relatedId: string; type: string; message: string } }) => {
    if (failNotification) throw new Error("notification failure");
    assert.equal(data.userId, "contractor");
    assert.equal(data.relatedId, "customer");
    assert.equal(data.type, "customer_follow_up_due");
    assert.doesNotMatch(data.message, /customer name|private note/i);
    notifications++;
  } },
};
mock("@/lib/prisma", { prisma: {
  contractorCustomer: {
    fields: { nextFollowUpAt: "field-reference" },
    findMany: async ({ where, take }: { where: { OR: unknown[] }; take: number }) => {
      assert.equal(take, 100);
      assert.equal(where.OR.length, 2);
      return activeContractor && ["new", "active"].includes(row.status) && row.nextFollowUpAt <= now &&
        (!row.followUpRemindedFor || +row.followUpRemindedFor !== +row.nextFollowUpAt)
        ? [{ id: row.id, contractorId: row.contractorId, nextFollowUpAt: row.nextFollowUpAt }] : [];
    },
  },
  $transaction: async (run: (transaction: typeof tx) => Promise<boolean>, options: { isolationLevel: string }) => {
    assert.equal(options.isolationLevel, "Serializable");
    const previous = row.followUpRemindedFor;
    try { return await run(tx); } catch (error) { row.followUpRemindedFor = previous; throw error; }
  },
} });
const { sendCustomerFollowUpReminders } = require("../lib/contractor-crm/customer-follow-up-reminders") as typeof import("../lib/contractor-crm/customer-follow-up-reminders");
const { getNotificationActionUrl } = require("../lib/notification-action-url") as typeof import("../lib/notification-action-url");

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.CONTRACTOR_CRM_ENABLED = "true";
  process.env.CONTRACTOR_CRM_DATABASE_READY = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_CRM_PREVIEW_ENABLED = "true";
  delete process.env.CONTRACTOR_CUSTOMER_FOLLOWUP_REMINDERS_ENABLED;
  assert.equal(await sendCustomerFollowUpReminders(now), null);
  process.env.CONTRACTOR_CUSTOMER_FOLLOWUP_REMINDERS_ENABLED = "true";
  assert.equal(await sendCustomerFollowUpReminders(now), null);
  process.env.CONTRACTOR_CUSTOMER_FOLLOWUP_REMINDERS_DATABASE_READY = "true";
  assert.deepEqual(await sendCustomerFollowUpReminders(now), { sent: 1, failed: 0 });
  assert.deepEqual(await sendCustomerFollowUpReminders(now), { sent: 0, failed: 0 });
  assert.equal(notifications, 1);
  row.nextFollowUpAt = new Date("2026-03-10T11:00:00.000Z");
  row.status = "completed";
  assert.deepEqual(await sendCustomerFollowUpReminders(now), { sent: 0, failed: 0 });
  row.status = "active";
  activeContractor = false;
  assert.deepEqual(await sendCustomerFollowUpReminders(now), { sent: 0, failed: 0 });
  activeContractor = true;
  failNotification = true;
  assert.deepEqual(await sendCustomerFollowUpReminders(now), { sent: 0, failed: 1 });
  assert.notEqual(+row.followUpRemindedFor!, +row.nextFollowUpAt);
  failNotification = false;
  changeBeforeClaim = true;
  assert.deepEqual(await sendCustomerFollowUpReminders(now), { sent: 0, failed: 0 });
  assert.equal(notifications, 1);
  assert.equal(getNotificationActionUrl({ type: "customer_follow_up_due" }), "/contractor/customers");
  console.log("Customer reminder gates, idempotency, privacy and rescheduling checks passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
