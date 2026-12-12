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

let admin = true;
let incomplete = false;
let reads = 0;
mock("@/lib/seo/admin-auth", { resolveSeoAdmin: async () => admin ? { id: "admin" } : null });
mock("@/lib/prisma", { prisma: {
  $queryRaw: async () => {
    reads++;
    return [{
      status: "settled", provider: "provider", model: "model", funding_sources: "trial",
      operation_count: "2", input_tokens: "1000", cached_input_tokens: "0", output_tokens: "200",
      credits_charged: "100", credits_reserved: "100", provider_cost_usd_micros: "1000000",
      cost_recorded_operations: incomplete ? "1" : "2",
    }];
  },
} });
const route = require("../app/api/admin/contractor-ai-economics/route") as typeof import("../app/api/admin/contractor-ai-economics/route");
const { NextRequest } = require("next/server") as typeof import("next/server");
const params = "scenario=1&packageCredits=100&usdToCadMicros=1250000&targetMarginBps=2000&processorFeeBps=300&processorFixedCents=25&overheadCents=0";

async function main() {
  admin = false;
  assert.equal((await route.GET(new NextRequest(`http://localhost?${params}`))).status, 403);
  assert.equal(reads, 0);
  admin = true;
  assert.equal((await route.GET(new NextRequest("http://localhost?scenario=1"))).status, 400);
  assert.equal(reads, 0);
  let response = await route.GET(new NextRequest(`http://localhost?${params}`));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).payAsYouGoScenario, {
    status: "illustrative", isScenario: true, providerCostCadCents: 125, minimumPriceCadCents: 195,
  });
  response = await route.GET(new NextRequest(
    `http://localhost?${params}&packageCredits=200`,
  ));
  const packageScenarioData = await response.json();
  const packageScenarios = packageScenarioData.payAsYouGoScenarios;
  assert.deepEqual(
    packageScenarios.map((scenario: { packageCredits: number; minimumPriceCadCents: number }) => ({
      packageCredits: scenario.packageCredits,
      minimumPriceCadCents: scenario.minimumPriceCadCents,
    })),
    [
      { packageCredits: 100, minimumPriceCadCents: 195 },
      { packageCredits: 200, minimumPriceCadCents: 358 },
    ],
  );
  assert.equal(packageScenarioData.payAsYouGoScenario, null);
  incomplete = true;
  response = await route.GET(new NextRequest(`http://localhost?${params}`));
  assert.equal((await response.json()).payAsYouGoScenario.status, "unavailable");
  console.log("Admin AI economics scenarios require complete tracked costs");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
