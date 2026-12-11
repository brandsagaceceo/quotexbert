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

let aiEnabled = false;
let homeowner = false;
let budget = false;
let providerCalls = 0;
let budgetCalls = 0;
mock("@/lib/ai-assistant", { isQuoteXbertAiEnabled: () => aiEnabled });
mock("@/lib/homeowner-auth", { resolveHomeownerIdentity: async () => homeowner
  ? { success: true, user: { dbUserId: "homeowner" }, homeownerIds: ["homeowner"] }
  : { success: false, error: "Homeowner access required", status: 403 } });
mock("@/lib/ai-usage-budget", { reserveGlobalAiRequest: async (feature: string) => {
  assert.equal(feature, "homeowner_estimator");
  budgetCalls++;
  return budget;
} });
mock("@/lib/openai-client", {
  OPENAI_MODELS: { quickEstimator: "model" },
  getOpenAIClient: () => ({ chat: { completions: { create: async (input: { store: boolean }) => {
    providerCalls++;
    assert.equal(input.store, false);
    return { choices: [{ message: { content: JSON.stringify({ estimatedCostLow: 100 }) } }] };
  } } } }),
});
const route = require("../app/api/ai-quote/route") as typeof import("../app/api/ai-quote/route");
const { NextRequest } = require("next/server") as typeof import("next/server");
function request(body: unknown) {
  return new NextRequest("http://localhost/api/ai-quote", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
}
async function main() {
  const body = { jobDescription: "Cabinets", category: "Kitchen", city: "Toronto" };
  delete process.env.LEGACY_HOMEOWNER_AI_ESTIMATOR_ENABLED;
  assert.equal((await route.POST(request(body))).status, 503);
  process.env.LEGACY_HOMEOWNER_AI_ESTIMATOR_ENABLED = "true";
  assert.equal((await route.POST(request(body))).status, 503);
  aiEnabled = true;
  assert.equal((await route.POST(request(body))).status, 403);
  homeowner = true;
  assert.equal((await route.POST(request({ ...body, jobDescription: "" }))).status, 400);
  assert.equal(budgetCalls, 0);
  assert.equal((await route.POST(request(body))).status, 429);
  assert.equal(providerCalls, 0);
  budget = true;
  const result = await route.POST(request(body));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).quote.estimatedCostLow, 100);
  assert.equal(providerCalls, 1);
  console.log("Legacy estimator requires explicit enablement, homeowner identity and global AI budget");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
