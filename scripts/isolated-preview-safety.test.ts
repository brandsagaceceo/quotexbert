import assert from "node:assert/strict";
import { NextRequest } from "next/server";

process.env.VERCEL_ENV = "preview";
process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
process.env.RESEND_API_KEY = "re_fixture";
process.env.OPENAI_API_KEY = "fixture-openai-key";
process.env.SEO_DRAFT_OPENAI_API_KEY = "fixture-seo-key";
process.env.ADMIN_EMAILS = "admin@example.com";

const ModuleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new ModuleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let authenticated = true;
let resendClients = 0;
let fetches = 0;
mock("resend", {
  Resend: class {
    constructor() { resendClients++; }
  },
});
mock("@clerk/nextjs/server", {
  auth: async () => ({ userId: authenticated ? "test-user" : null }),
});
mock("@/lib/server-auth", {
  resolveAuthUser: async () => authenticated
    ? { user: { dbUserId: "test-user" } }
    : { error: "Unauthorized", status: 401 },
});
mock("@/lib/prisma", {
  prisma: {
    user: {
      findFirst: async () => ({ email: "admin@example.com" }),
      findMany: async () => { throw new Error("Campaign must not enumerate recipients"); },
    },
  },
});
mock("@/lib/upload", {});
mock("@/lib/ai-usage-budget", {});
globalThis.fetch = async () => {
  fetches++;
  throw new Error("External requests are not allowed in this test");
};

const { sendSharedEmail } = require("../lib/email") as typeof import("../lib/email");
const { getOpenAIClient, getSeoDraftingClient } = require("../lib/openai-client") as typeof import("../lib/openai-client");
const { POST: transcribe } = require("../app/api/transcribe/route") as typeof import("../app/api/transcribe/route");
const { POST: visualize } = require("../app/api/visualizer/generate/route") as typeof import("../app/api/visualizer/generate/route");
const { POST: campaign } = require("../app/api/admin/campaign/contractor-announcement/route") as typeof import("../app/api/admin/campaign/contractor-announcement/route");

async function main() {
  const email = await sendSharedEmail({ to: "test@example.com", subject: "Test", html: "<p>Test</p>" });
  assert.equal(email.success, false);
  assert.equal(resendClients, 0);
  assert.equal(getOpenAIClient(), null);
  assert.equal(getSeoDraftingClient(), null);

  assert.equal((await transcribe(new NextRequest("https://example.com/api/transcribe", { method: "POST" }))).status, 503);
  assert.equal((await visualize(new Request("https://example.com/api/visualizer/generate", { method: "POST" }))).status, 503);
  const campaignResponse = await campaign(new NextRequest("https://example.com/api/admin/campaign/contractor-announcement", {
    method: "POST",
    body: JSON.stringify({ mode: "live", confirmLive: "SEND_LIVE_EMAILS" }),
  }));
  assert.equal(campaignResponse.status, 503);
  assert.equal(fetches, 0);

  authenticated = false;
  assert.equal((await transcribe(new NextRequest("https://example.com/api/transcribe", { method: "POST" }))).status, 401);
  assert.equal((await visualize(new Request("https://example.com/api/visualizer/generate", { method: "POST" }))).status, 401);

  process.env.VERCEL_ENV = "production";
  assert.notEqual(getOpenAIClient(), null);
  assert.notEqual(getSeoDraftingClient(), null);
  process.env.VERCEL_ENV = "preview";
  assert.equal(getOpenAIClient(), null);
  console.log("Isolated Preview outbound safety tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
