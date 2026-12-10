import assert from "node:assert/strict";
import { isAmazonCreatorsLookupEnabled, lookupAmazonCanadaItem } from "../lib/inspiration/amazon-creators-api";

async function main() {
  assert.equal(isAmazonCreatorsLookupEnabled(), false);
  const calls: { url: string; options: RequestInit }[] = [];
  const mockFetch: typeof fetch = async (input, options) => {
    calls.push({ url: String(input), options: options || {} });
    if (calls.length === 1)
      return Response.json({ access_token: "mock-token" });
    return Response.json({
      itemsResult: { items: [{
        asin: "B012345678",
        detailPageURL: "https://www.amazon.ca/dp/B012345678?tag=example-20",
        itemInfo: { title: { displayValue: "Verified cabinet" } },
      }] },
    });
  };
  const item = await lookupAmazonCanadaItem("B012345678", "example-20", { clientId: "test-id", clientSecret: "test-secret" }, mockFetch);
  assert.deepEqual(item, {
    asin: "B012345678",
    name: "Verified cabinet",
    trackingUrl: "https://www.amazon.ca/dp/B012345678?tag=example-20",
  });
  assert.equal(calls[0]?.url, "https://api.amazon.com/auth/o2/token");
  assert.equal(calls[1]?.url, "https://creatorsapi.amazon/catalog/v1/getItems");
  const body = JSON.parse(String(calls[1]?.options.body));
  assert.equal(body.marketplace, "www.amazon.ca");
  assert.deepEqual(body.resources, ["itemInfo.title"]);
  await assert.rejects(() => lookupAmazonCanadaItem("invalid", "example-20", { clientId: "id", clientSecret: "secret" }, mockFetch), /CONFIGURATION_INVALID/);
  let callCount = 0;
  const spoofedFetch: typeof fetch = async () => {
    callCount++;
    return callCount === 1
      ? Response.json({ access_token: "mock-token" })
      : Response.json({ itemsResult: { items: [{
          asin: "B012345678",
          detailPageURL: "https://www.amazon.ca/dp/B000000000?tag=example-20",
          itemInfo: { title: { displayValue: "Different item" } },
        }] } });
  };
  await assert.rejects(() => lookupAmazonCanadaItem("B012345678", "example-20", { clientId: "id", clientSecret: "secret" }, spoofedFetch), /RESPONSE_INVALID/);
  const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
  function mock(name: string, exports: object) {
    const filename = require.resolve(name);
    const module = new moduleConstructor(filename);
    module.filename = filename;
    module.loaded = true;
    module.exports = exports;
    require.cache[filename] = module;
  }
  let reads = 0;
  mock("@/lib/seo/admin-auth", { resolveSeoAdmin: async () => ({ id: "admin" }) });
  mock("@/lib/inspiration/feature-flags", { canWriteInspirationContent: () => true });
  mock("@/lib/prisma", { prisma: { seoPublishingSettings: { findUnique: async () => { reads++; return null; } } } });
  const route = require("../app/api/admin/inspiration/creators-lookup/route") as { POST: (request: Request) => Promise<Response> };
  const response = await route.POST(new Request("http://localhost", { method: "POST", body: JSON.stringify({ asin: "B012345678", confirmed: true }) }));
  assert.equal(response.status, 503);
  assert.equal(reads, 0);
  console.log("Amazon Creators API preparation tests passed without network calls");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
