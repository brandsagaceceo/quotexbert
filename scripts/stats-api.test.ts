import assert from "node:assert/strict";
import test from "node:test";

let failQuery = false;
const prisma = {
  lead: {
    count: async () => {
      if (failQuery) throw new Error("simulated database failure");
      return 17;
    },
  },
  user: {
    count: async () => 9,
  },
  review: {
    aggregate: async () => ({ _avg: { rating: 4.26 } }),
    count: async () => 11,
  },
};

const ModuleConstructor = require("node:module").Module as new (id: string) => NodeModule;
const filename = require.resolve("@/lib/prisma");
const mocked = new ModuleConstructor(filename);
mocked.filename = filename;
mocked.loaded = true;
mocked.exports = { prisma };
require.cache[filename] = mocked;

const { GET } = require("../app/api/stats/route") as {
  GET: () => Promise<Response>;
};

test("stats API returns live database counts", async () => {
  const response = await GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    totalJobs: 17,
    totalContractors: 9,
    avgRating: 4.3,
    totalReviews: 11,
  });
});

test("stats API reports database failures instead of returning demo metrics", async () => {
  failQuery = true;
  const originalError = console.error;
  console.error = () => {};
  try {
    const response = await GET();
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "Failed to fetch stats" });
  } finally {
    failQuery = false;
    console.error = originalError;
  }
});
