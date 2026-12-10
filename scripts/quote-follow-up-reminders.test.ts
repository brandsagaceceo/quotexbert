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
const row = { contractorId: "contractor", quoteId: "quote", dueAt: new Date("2026-03-10T10:00:00.000Z"), remindedFor: null as Date | null };
let valid = true;
let failNotification = false;
let changeBeforeClaim = false;
let notifications = 0;
const quoteStore = { findFirst: async () => valid ? { jobId: "job", conversation: { jobId: "job" } } : null };
const tx = {
  user: { findFirst: async () => ({ id: "contractor" }) },
  quote: quoteStore,
  contractorQuoteFollowUp: { updateMany: async ({ where, data }: { where: { dueAt: Date }; data: { remindedFor: Date } }) => {
    if (changeBeforeClaim) row.dueAt = new Date(now.getTime() + 60_000);
    if (+row.dueAt !== +where.dueAt || (row.remindedFor && +row.remindedFor === +where.dueAt)) return { count: 0 };
    row.remindedFor = data.remindedFor;
    return { count: 1 };
  } },
  notification: { create: async ({ data }: { data: { userId: string; relatedId: string; type: string; message: string } }) => {
    if (failNotification) throw new Error("notification failure");
    assert.equal(data.userId, "contractor");
    assert.equal(data.relatedId, "quote");
    assert.equal(data.type, "quote_follow_up_due");
    assert.doesNotMatch(data.message, /private note/i);
    notifications++;
  } },
};
mock("@/lib/prisma", { prisma: {
  contractorQuoteFollowUp: {
    fields: { dueAt: "field-reference" },
    findMany: async ({ where, take }: { where: { OR: unknown[] }; take: number }) => {
      assert.equal(take, 100);
      assert.equal(where.OR.length, 2);
      return row.dueAt <= now && (!row.remindedFor || +row.remindedFor !== +row.dueAt)
        ? [{ contractorId: row.contractorId, quoteId: row.quoteId, dueAt: row.dueAt }] : [];
    },
  },
  $transaction: async (run: (transaction: typeof tx) => Promise<boolean>, options: { isolationLevel: string }) => {
    assert.equal(options.isolationLevel, "Serializable");
    const previous = row.remindedFor;
    try { return await run(tx); } catch (error) { row.remindedFor = previous; throw error; }
  },
} });
const { sendQuoteFollowUpReminders } = require("../lib/contractor-crm/quote-follow-up-reminders") as typeof import("../lib/contractor-crm/quote-follow-up-reminders");
const { getNotificationActionUrl } = require("../lib/notification-action-url") as typeof import("../lib/notification-action-url");

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.CONTRACTOR_CRM_ENABLED = "true";
  process.env.CONTRACTOR_CRM_DATABASE_READY = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_CRM_PREVIEW_ENABLED = "true";
  process.env.CONTRACTOR_QUOTE_FOLLOWUPS_ENABLED = "true";
  process.env.CONTRACTOR_QUOTE_FOLLOWUPS_DATABASE_READY = "true";
  delete process.env.CONTRACTOR_QUOTE_FOLLOWUP_REMINDERS_ENABLED;
  assert.equal(await sendQuoteFollowUpReminders(now), null);
  process.env.CONTRACTOR_QUOTE_FOLLOWUP_REMINDERS_ENABLED = "true";
  process.env.CONTRACTOR_QUOTE_FOLLOWUP_REMINDERS_DATABASE_READY = "true";
  assert.deepEqual(await sendQuoteFollowUpReminders(now), { sent: 1, failed: 0 });
  assert.deepEqual(await sendQuoteFollowUpReminders(now), { sent: 0, failed: 0 });
  assert.equal(notifications, 1);
  row.dueAt = new Date("2026-03-10T11:00:00.000Z");
  valid = false;
  assert.deepEqual(await sendQuoteFollowUpReminders(now), { sent: 0, failed: 1 });
  valid = true;
  failNotification = true;
  assert.deepEqual(await sendQuoteFollowUpReminders(now), { sent: 0, failed: 1 });
  assert.notEqual(+row.remindedFor!, +row.dueAt);
  failNotification = false;
  changeBeforeClaim = true;
  assert.deepEqual(await sendQuoteFollowUpReminders(now), { sent: 0, failed: 0 });
  assert.equal(notifications, 1);
  assert.equal(getNotificationActionUrl({ type: "quote_follow_up_due", relatedId: "quote", relatedType: "quote" }), "/contractor/quotes?quoteId=quote");
  console.log("Quote reminder gates, idempotency, privacy and rescheduling checks passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
