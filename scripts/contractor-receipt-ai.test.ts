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

let authorized = true;
let owner = "owner";
let spending = true;
let receiptPath = "private-receipt";
let providerError = false;
let changeDuringProvider = false;
let reservations = 0;
let releases = 0;
let settlements = 0;
let providerCalls = 0;
let failResultSave = false;
const entry = () => ({ receiptPath, updatedAt: new Date("2026-03-01T00:00:00Z") });
const settings = { settingsRevision: 4, dailyCreditLimit: 50, monthlyCreditLimit: 100, allowUniversalCreditFallback: false };
type ResultRow = { contractorId: string; requestId: string; entryId: string; receiptVersion: string; suggestions: unknown; creditsCharged: number; remainingCredits: number; expiresAt: Date };
let savedResult: ResultRow | null = null;
const currentResult = (): ResultRow | null => savedResult;
const tx = {
  contractorJobFinancialEntry: { findFirst: async () => entry() },
  contractorAutoPilotSettings: { findUnique: async () => settings },
  user: { findUnique: async () => ({ role: "contractor", isActive: true }) },
  contractorReceiptAiResult: {
    create: async ({ data }: { data: ResultRow }) => {
      if (failResultSave) throw new Error("result storage failed");
      savedResult = data;
    },
    findUnique: async ({ where }: { where: { contractorId_requestId: { contractorId: string; requestId: string } } }) => {
      if (savedResult?.contractorId !== where.contractorId_requestId.contractorId ||
          savedResult?.requestId !== where.contractorId_requestId.requestId) return null;
      return savedResult;
    },
  },
};
mock("@/lib/prisma", { prisma: {
  ...tx,
  $transaction: async (run: (transaction: typeof tx) => Promise<unknown>) => run(tx),
} });
mock("@/lib/contractor-finances/receipts", {
  getReceiptScope: async () => authorized
    ? { contractorId: owner, where: { contractorId: owner } }
    : { response: new Response(null, { status: 404 }) },
});
mock("@/lib/contractor-finances/receipt-reconciliation", { isReceiptReconciliationEnabled: () => true });
mock("@/lib/ai-assistant", { isQuoteXbertAiEnabled: () => true });
mock("@/lib/contractor-autopilot/flags", { isContractorAutoPilotDatabaseReady: () => true });
mock("@/lib/credit-flags", {
  isContractorAiCreditSpendingEnabled: () => spending,
  isUniversalAiCreditFallbackEnabled: () => false,
});
mock("@/lib/ai-usage-budget", { reserveGlobalAiRequest: async () => true });
mock("@/lib/upload", { getContractorReceipt: async () => ({
  stream: new Blob(["private receipt"]).stream(), blob: { contentType: "image/png" },
}) });
mock("@/lib/openai-client", {
  OPENAI_MODELS: { costEffective: "routine" },
  getOpenAIClient: () => ({ responses: { create: async () => {
    providerCalls++;
    if (providerError) throw new Error("provider unavailable");
    if (changeDuringProvider) receiptPath = "replacement";
    return {
      output_text: JSON.stringify({ merchant: "Store", occurredOn: "2026-03-01", subtotal: "10.00", tax: "1.30", total: "11.30" }),
      usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 0 }, output_tokens: 50 },
    };
  } } }),
});
mock("@/lib/ai-credit-meter", {
  getAiCreditMeterConfig: () => ({ model: "routine", maxInputTokens: 1000, dailyCreditLimit: 100, monthlyCreditLimit: 200 }),
  isValidAiCreditRequestId: (value: string) => value === "valid-id",
  calculateReservedAiCredits: () => 10,
  calculateActualAiCredits: () => 4,
  calculateProviderCostUsdMicros: () => BigInt(123),
  reserveContractorAiCredits: async (input: { operationType: string; config: { dailyCreditLimit: number; monthlyCreditLimit: number } }) => {
    assert.equal(input.operationType, "receipt");
    assert.equal(input.config.dailyCreditLimit, 50);
    assert.equal(input.config.monthlyCreditLimit, 100);
    reservations++;
    return { status: "reserved", reservation: { operationId: "operation" } };
  },
  releaseContractorAiCredits: async () => { releases++; },
  settleContractorAiCredits: async () => { settlements++; return { balanceCredits: 96, universalBalanceCredits: 0 }; },
});

const { suggestReceiptWithAi, recoverReceiptAiResult, parseAiReceiptSuggestions } = require("../lib/contractor-finances/receipt-ai") as typeof import("../lib/contractor-finances/receipt-ai");
const request = (body: object) => new Request("http://localhost", { method: "POST", body: JSON.stringify(body) });

async function main() {
  delete process.env.CONTRACTOR_RECEIPT_AI_ENABLED;
  assert.equal((await suggestReceiptWithAi("job", "job", "entry", request({ requestId: "valid-id" }))).status, 503);
  process.env.CONTRACTOR_RECEIPT_AI_ENABLED = "true";
  process.env.CONTRACTOR_RECEIPT_AI_MAX_INPUT_TOKENS = "1000";
  process.env.CONTRACTOR_RECEIPT_AI_RESULT_DATABASE_READY = "true";
  process.env.CONTRACTOR_RECEIPT_AI_RESULT_CLEANUP_READY = "true";
  spending = false;
  assert.equal((await suggestReceiptWithAi("job", "job", "entry", request({ requestId: "valid-id" }))).status, 503);
  spending = true;
  authorized = false;
  assert.equal((await suggestReceiptWithAi("project", "project", "entry", request({ requestId: "valid-id" }))).status, 404);
  authorized = true;
  const preflight = await suggestReceiptWithAi("job", "job", "entry", request({ requestId: "valid-id" }));
  const preview = await preflight.json();
  assert.equal(preflight.status, 409);
  assert.equal(preview.maxCredits, 10);
  assert.equal(reservations, 0);
  assert.equal(providerCalls, 0);
  const approval = { requestId: "valid-id", approvedMaxCredits: 10, approvedVersion: preview.receiptVersion };
  receiptPath = "replacement";
  assert.equal((await suggestReceiptWithAi("job", "job", "entry", request(approval))).status, 409);
  assert.equal(reservations, 0);
  receiptPath = "private-receipt";
  const result = await suggestReceiptWithAi("job", "job", "entry", request(approval));
  assert.equal(result.status, 200);
  assert.deepEqual((await result.json()).suggestions, {
    merchant: "Store", occurredOn: "2026-03-01", subtotal: "10.00", tax: "1.30", total: "11.30",
  });
  assert.equal(settlements, 1);
  assert.equal(releases, 0);
  spending = false;
  const recovered = await recoverReceiptAiResult("job", "job", "entry", new Request("http://localhost?requestId=valid-id"));
  assert.equal(recovered.status, 200);
  assert.equal((await recovered.json()).creditsCharged, 4);
  assert.equal(providerCalls, 1, "recovery must not call the provider");
  owner = "other";
  assert.equal((await recoverReceiptAiResult("job", "job", "entry", new Request("http://localhost?requestId=valid-id"))).status, 404);
  owner = "owner";
  receiptPath = "replacement";
  assert.equal((await recoverReceiptAiResult("job", "job", "entry", new Request("http://localhost?requestId=valid-id"))).status, 404);
  receiptPath = "private-receipt";
  const saved = currentResult();
  assert.ok(saved);
  const expiration = saved.expiresAt;
  saved.expiresAt = new Date(0);
  assert.equal((await recoverReceiptAiResult("job", "job", "entry", new Request("http://localhost?requestId=valid-id"))).status, 404);
  saved.expiresAt = expiration;
  spending = true;
  providerError = true;
  assert.equal((await suggestReceiptWithAi("job", "job", "entry", request(approval))).status, 503);
  assert.equal(releases, 1);
  providerError = false;
  changeDuringProvider = true;
  assert.equal((await suggestReceiptWithAi("job", "job", "entry", request(approval))).status, 503);
  assert.equal(releases, 2);
  assert.equal(settlements, 1);
  changeDuringProvider = false;
  receiptPath = "private-receipt";
  failResultSave = true;
  const failedSave = await suggestReceiptWithAi("job", "job", "entry", request(approval));
  assert.equal(failedSave.status, 503);
  assert.match((await failedSave.json()).error, /credit history/);
  assert.equal(releases, 3);
  assert.equal(parseAiReceiptSuggestions({ merchant: null, occurredOn: "2026-02-30", subtotal: null, tax: null, total: null }), null);
  assert.equal(parseAiReceiptSuggestions({ merchant: null, occurredOn: null, subtotal: null, tax: null, total: "-1.00" }), null);
  console.log("Private receipt AI approval, ownership, review and release checks passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
