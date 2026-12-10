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
let written = "";
let deletions = 0;
mock("@vercel/blob", {
  put: async (pathname: string, bytes: Buffer, options: Record<string, unknown>) => {
    written = pathname;
    assert.deepEqual(bytes, Buffer.from("original"));
    assert.equal(options.access, "private");
    assert.equal(options.addRandomSuffix, false);
    return { pathname };
  },
  get: async (pathname: string, options: Record<string, unknown>) => {
    assert.equal(pathname, written);
    assert.equal(options.access, "private");
    assert.equal(options.useCache, false);
    return null;
  },
  del: async (pathname: string) => { assert.equal(pathname, written); deletions++; },
});
mock("@vercel/oidc", { getVercelOidcTokenSync: () => "test-only" });
const storage = require("../lib/upload") as typeof import("../lib/upload");

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.PRIVATE_BLOB_STORE_ID = "test-store";
  const path = storage.createContractorReceiptPath("contractor", "entry", "image/png");
  assert.match(path, /^contractor-receipts\/contractor\/entry\/[A-Za-z0-9_-]+\.png$/);
  await storage.uploadContractorReceipt(Buffer.from("original"), "contractor", "entry", "image/png", path);
  await storage.getContractorReceipt(path, "contractor", "entry");
  await assert.rejects(() => storage.getContractorReceipt(path, "other", "entry"), /INVALID_RECEIPT_PATH/);
  await assert.rejects(() => storage.getContractorReceipt(path, "contractor", "other"), /INVALID_RECEIPT_PATH/);
  assert.throws(() => storage.createContractorReceiptPath("../bad", "entry", "image/png"), /INVALID_RECEIPT_PATH/);
  await assert.rejects(() => storage.uploadContractorReceipt(Buffer.from("original"), "other", "entry", "image/png", path), /INVALID_RECEIPT_PATH/);
  await storage.deleteContractorReceipt(path, "contractor", "entry");
  assert.equal(deletions, 1);
  console.log("Contractor receipt private storage checks passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
