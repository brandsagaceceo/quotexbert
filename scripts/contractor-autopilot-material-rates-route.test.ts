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

let materialRatesEnabled = true;
let existingRates = [{ id: "owned-rate" }];
let deleteCalls = 0;
let settingsWrites = 0;
const createdRates: Array<Record<string, unknown>> = [];
const tx = {
  contractorAutoPilotMaterialRate: {
    findMany: async () => existingRates,
    deleteMany: async () => {
      deleteCalls++;
      return { count: existingRates.length };
    },
    create: async ({ data }: { data: Record<string, unknown> }) => {
      createdRates.push(data);
      return data;
    },
  },
  contractorAutoPilotSettings: {
    upsert: async ({ create }: { create: Record<string, unknown> }) => {
      settingsWrites++;
      return { ...create, settingsRevision: settingsWrites };
    },
  },
};

mock("@/lib/prisma", {
  prisma: {
    user: {
      findUnique: async () => ({
        id: "contractor",
        role: "contractor",
        isActive: true,
      }),
    },
    $transaction: async (run: (transaction: typeof tx) => Promise<unknown>) =>
      run(tx),
  },
});
mock("@/lib/server-auth", {
  resolveAuthUser: async () => ({ user: { dbUserId: "contractor" } }),
});
mock("@/lib/contractor-autopilot/flags", {
  isContractorAutoPilotDatabaseReady: () => true,
  isContractorAutoPilotEnabled: () => false,
  isContractorMaterialRatesEnabled: () => materialRatesEnabled,
});
mock("@/lib/contractor-autopilot/model", {
  getAutoPilotModel: () => "model",
});
mock("@/lib/contractor-autopilot/estimate-queue", {
  isAutoPilotEstimateQueueEnabled: () => false,
});
mock("@/lib/ai-credit-meter", {
  getAiCreditMeterConfig: () => null,
});
mock("@/lib/credit-flags", {
  isUniversalAiCreditFallbackEnabled: () => false,
});
mock("@/lib/job-appointments/flags", {
  areJobAppointmentsEnabled: () => false,
});

const route = require("../app/api/contractor/autopilot/route") as typeof import("../app/api/contractor/autopilot/route");
const { NextRequest } = require("next/server") as typeof import("next/server");
const patch = (body: unknown) =>
  route.PATCH(
    new NextRequest("http://localhost", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  );

async function main() {
  const saved = await patch({
    materialRates: [
      {
        id: "owned-rate",
        label: "Tile",
        unit: "box",
        unitPriceCents: 2_500,
      },
    ],
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(createdRates[0], {
    id: "owned-rate",
    contractorId: "contractor",
    label: "Tile",
    unit: "box",
    unitPriceCents: 2_500,
  });
  assert.equal(settingsWrites, 1, "saving rates advances AutoPilot settings revision");

  existingRates = [];
  const foreignRate = await patch({
    materialRates: [
      { id: "another-contractors-rate", label: "Lumber", unit: "piece", unitPriceCents: 1_000 },
    ],
  });
  assert.equal(foreignRate.status, 409);
  assert.equal(settingsWrites, 1, "foreign IDs cannot replace contractor-owned rates");

  materialRatesEnabled = false;
  const gated = await patch({ materialRates: [] });
  assert.equal(gated.status, 503);
  assert.equal(settingsWrites, 1, "the default-off gate prevents catalog writes");
  assert.equal(deleteCalls, 1);
  console.log("Contractor material pricing is gated and contractor-owned");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
