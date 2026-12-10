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

let customerResult: { sent: number; failed: number } | null = null;
let called = 0;
mock("@/lib/prisma", { prisma: { lead: { findMany: async () => [] } } });
mock("@/lib/contractor-crm/quote-follow-up-reminders", { sendQuoteFollowUpReminders: async () => null });
mock("@/lib/contractor-crm/customer-follow-up-reminders", { sendCustomerFollowUpReminders: async () => { called++; return customerResult; } });
const route = require("../app/api/cron/contractor-followup/route") as typeof import("../app/api/cron/contractor-followup/route");

async function main() {
  process.env.CRON_SECRET = "test-secret";
  const request = (secret: string) => new NextRequest("http://localhost/api/cron/contractor-followup", {
    method: "POST", headers: { authorization: `Bearer ${secret}` },
  });
  assert.equal((await route.POST(request("incorrect"))).status, 401);
  assert.equal(called, 0);
  let response = await route.POST(request("test-secret"));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).customerReminders, null);
  customerResult = { sent: 1, failed: 1 };
  response = await route.POST(request("test-secret"));
  assert.equal(response.status, 207);
  assert.deepEqual((await response.json()).customerReminders, customerResult);
  console.log("Customer reminder cron authorization and partial failure checks passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
