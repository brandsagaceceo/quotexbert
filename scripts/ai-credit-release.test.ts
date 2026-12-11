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

let status = "reserved";
let refunds = 0;
const tx = {
  aiCreditTransaction: {
    findUnique: async () => ({ id: "entry", source: "trial", metadata: { meteringStatus: status } }),
    update: async () => { status = "refunded"; },
  },
  universalCreditTransaction: {
    findUnique: async () => ({ id: "entry", metadata: { meteringStatus: status } }),
    update: async () => { status = "refunded"; },
  },
};
mock("@/lib/prisma", { prisma: { $transaction: async (run: (value: typeof tx) => Promise<unknown>) => run(tx) } });
const postRefund = async () => {
  refunds++;
  return { status: "applied" };
};
mock("@/lib/contractor-credits", { postAiCreditEntry: postRefund, postUniversalCreditEntry: postRefund });
const { releaseContractorAiCredits } = require("../lib/ai-credit-meter") as typeof import("../lib/ai-credit-meter");
const reservation = {
  contractorId: "contractor", operationId: "operation", model: "model",
  items: [{ wallet: "ai" as const, source: "trial" as const, usageId: "usage", idempotencyKey: "key", credits: 3 }],
  totalCredits: 3, estimatedInputTokens: 1, maxOutputTokens: 1,
};

async function main() {
  await releaseContractorAiCredits(reservation);
  assert.equal(refunds, 1);
  assert.equal(status, "refunded");
  await releaseContractorAiCredits(reservation);
  assert.equal(refunds, 1, "retry must not refund twice");
  status = "settled";
  await releaseContractorAiCredits(reservation);
  assert.equal(refunds, 1, "settled usage must not be refunded");
  status = "unknown";
  await assert.rejects(() => releaseContractorAiCredits(reservation), /INVALID_STATUS/);
  assert.equal(refunds, 1);
  const universal = {
    ...reservation,
    items: [{ ...reservation.items[0]!, wallet: "universal" as const, source: "purchased" as const }],
  };
  await assert.rejects(() => releaseContractorAiCredits(universal), /INVALID_STATUS/);
  status = "reserved";
  await releaseContractorAiCredits(universal);
  await releaseContractorAiCredits(universal);
  assert.equal(refunds, 2, "universal reservation must also be refunded only once");
  console.log("AI reservation release rejects unknown status and never refunds settled entries");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
