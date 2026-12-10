import assert from "node:assert/strict";

const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let written = "";
let putOptions: Record<string, unknown> = {};
let getOptions: Record<string, unknown> = {};
mock("@vercel/blob", {
  put: async (pathname: string, bytes: Buffer, options: Record<string, unknown>) => {
    written = pathname;
    putOptions = options;
    assert.deepEqual(bytes, Buffer.from("original"));
    return { pathname };
  },
  get: async (pathname: string, options: Record<string, unknown>) => {
    assert.equal(pathname, written);
    getOptions = options;
    return null;
  },
  del: async () => { throw new Error("unexpected deletion"); },
});
mock("@vercel/oidc", { getVercelOidcTokenSync: () => "test-only" });
const storage = require("../lib/upload") as typeof import("../lib/upload");

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.PRIVATE_BLOB_STORE_ID = "test-store";
  const fingerprint = "a".repeat(64);
  const path = await storage.uploadConversationImage(Buffer.from("original"), "conversation", "image/png", fingerprint);
  assert.match(path, /^conversation-images\/conversation\/[A-Za-z0-9_-]+\.png$/);
  assert.equal(putOptions.access, "private");
  assert.equal(putOptions.addRandomSuffix, false);
  assert.equal(putOptions.contentType, "image/png");
  await storage.getConversationImage(path, "conversation");
  assert.equal(getOptions.access, "private");
  assert.equal(getOptions.useCache, false);
  await assert.rejects(() => storage.getConversationImage(path, "another-conversation"), /INVALID_CONVERSATION_IMAGE_PATH/);
  await assert.rejects(() => storage.uploadConversationImage(Buffer.from("original"), "../bad", "image/png", fingerprint), /INVALID_CONVERSATION_IMAGE_PATH/);
  console.log("Conversation image private storage checks passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
