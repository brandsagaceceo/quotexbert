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

let admin = false;
let savedSettings: Record<string, unknown> | null = null;
let stored: Record<string, unknown> | null = null;
let callsQuery: Record<string, unknown> | null = null;
let deletion: Record<string, unknown> | null = null;
mock("@/lib/seo/admin-auth", { resolveSeoAdmin: async () => admin ? { id: "admin" } : null });
mock("@/lib/prisma", {
  prisma: {
    voiceReceptionistSettings: {
      findUnique: async () => savedSettings,
      upsert: async ({ create }: { create: Record<string, unknown> }) => { savedSettings = create; return create; },
    },
    voiceReceptionistCall: {
      findMany: async (args: Record<string, unknown>) => { callsQuery = args; return []; },
      aggregate: async () => ({ _sum: { estimatedCostUsdMicros: null }, _count: { _all: 0, estimatedCostUsdMicros: 0 } }),
      deleteMany: async (args: Record<string, unknown>) => { deletion = args; return { count: 1 }; },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (stored) throw new Error("Duplicate provider call");
        stored = data;
        return { id: "c12345678901234567890123" };
      },
    },
    $transaction: async (fn: (value: object) => Promise<unknown>) => fn({
      voiceReceptionistSettings: { findUnique: async () => savedSettings },
      analytics: { findMany: async () => [] },
    }),
  },
});

const settingsRoute = require("../app/api/admin/voice-receptionist/settings/route") as typeof import("../app/api/admin/voice-receptionist/settings/route");
const callsRoute = require("../app/api/admin/voice-receptionist/calls/route") as typeof import("../app/api/admin/voice-receptionist/calls/route");
const { prepareStoredVoiceCall, storeVoiceCall } = require("../lib/voice-receptionist/call-storage") as typeof import("../lib/voice-receptionist/call-storage");

const validSettings = {
  businessInformation: "QuoteXbert",
  greeting: "Welcome",
  privacyNotice: "Please consent before we retain a summary.",
  maxDurationSeconds: 300,
  monthlyBudgetUsdMicros: 5000000,
  estimatedRateUsdMicros: 20000,
  retentionDays: 30,
};
const call = {
  callSid: `CA${"1".repeat(32)}`,
  role: "homeowner" as const,
  startedAt: new Date("2026-12-01T10:00:00Z"),
  endedAt: new Date("2026-12-01T10:01:00Z"),
  estimatedCostUsdMicros: 10000,
  recordConsent: true,
  recordConsentAt: new Date("2026-12-01T10:00:10Z"),
  summaryConsent: true,
  summaryConsentAt: new Date("2026-12-01T10:00:20Z"),
  summary: "Planning a kitchen",
  callbackConsent: true,
  callbackConsentAt: new Date("2026-12-01T10:00:30Z"),
  callbackNumber: "+14165550123",
  callbackReason: "Planning question",
  humanFollowUpRequested: true,
};
const key = "a".repeat(64);
const now = new Date("2026-12-02T00:00:00Z");
function mutation(method: string, body: unknown, origin = "https://preview.example") {
  return new Request("https://preview.example/api/admin/voice-receptionist/settings", {
    method, headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
  });
}

async function main() {
  const old = {
    vercel: process.env.VERCEL_ENV,
    flag: process.env.VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY,
    hash: process.env.VOICE_RECEPTIONIST_CALL_HASH_KEY,
  };
  try {
    process.env.VERCEL_ENV = "preview";
    delete process.env.VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY;
    assert.equal((await settingsRoute.GET()).status, 404);
    process.env.VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY = "true";
    assert.equal((await settingsRoute.GET()).status, 403);
    admin = true;
    assert.equal((await settingsRoute.PUT(mutation("PUT", validSettings, "https://attacker.example"))).status, 403);
    assert.equal((await settingsRoute.PUT(mutation("PUT", { ...validSettings, enabled: true }))).status, 400);
    assert.equal((await settingsRoute.PUT(mutation("PUT", { ...validSettings, retentionDays: 366 }))).status, 400);
    assert.equal((await settingsRoute.PUT(mutation("PUT", validSettings))).status, 200);
    assert.equal(savedSettings && Reflect.get(savedSettings, "enabled"), false);
    const settingsResponse = await settingsRoute.GET();
    assert.match(settingsResponse.headers.get("cache-control") || "", /no-store/);
    const historyResponse = await callsRoute.GET();
    assert.equal(historyResponse.status, 200);
    assert.match(historyResponse.headers.get("cache-control") || "", /no-store/);
    assert.ok(callsQuery && Reflect.get(callsQuery, "where"));
    assert.equal((await callsRoute.DELETE(mutation("DELETE", { purgeExpired: true }, "https://attacker.example"))).status, 403);
    assert.equal((await callsRoute.DELETE(mutation("DELETE", {}))).status, 400);
    assert.equal((await callsRoute.DELETE(mutation("DELETE", { purgeExpired: true }))).status, 200);
    assert.ok(deletion && Reflect.get(deletion, "where"));

    const prepared = prepareStoredVoiceCall(call, 30, key, now);
    assert.equal(prepared.providerCallHash.length, 64);
    assert.notEqual(prepared.providerCallHash, call.callSid);
    assert.equal(prepared.expiresAt.toISOString(), "2026-12-31T10:00:00.000Z");
    assert.throws(() => prepareStoredVoiceCall({ ...call, recordConsent: false }, 30, key, now));
    assert.throws(() => prepareStoredVoiceCall({ ...call, summaryConsent: false, summaryConsentAt: null }, 30, key, now));
    assert.throws(() => prepareStoredVoiceCall({ ...call, callbackConsent: false, callbackConsentAt: null }, 30, key, now));
    assert.throws(() => prepareStoredVoiceCall({ ...call, summaryConsentAt: null }, 30, key, now));
    assert.throws(() => prepareStoredVoiceCall(call, 1, key, new Date("2026-12-03T00:00:00Z")));
    assert.throws(() => prepareStoredVoiceCall(call, 30, "weak", now));
    const anonymous = prepareStoredVoiceCall({
      ...call, summaryConsent: false, summaryConsentAt: null, summary: null,
      callbackConsent: false, callbackConsentAt: null, callbackNumber: null, callbackReason: null,
    }, 30, key, now);
    assert.equal(anonymous.summary, null);
    assert.equal(anonymous.callbackNumber, null);

    process.env.VOICE_RECEPTIONIST_CALL_HASH_KEY = key;
    const start = new Date(Date.now() - 60000);
    const currentCall = { ...call, startedAt: start, endedAt: new Date(),
      recordConsentAt: start, summaryConsentAt: start, callbackConsentAt: start };
    await storeVoiceCall(currentCall);
    assert.ok(stored && !JSON.stringify(stored).includes(call.callSid));
    await assert.rejects(storeVoiceCall(currentCall), /Duplicate provider call/);
    process.env.VERCEL_ENV = "production";
    assert.equal((await settingsRoute.GET()).status, 404);
    assert.equal((await callsRoute.GET()).status, 404);
    await assert.rejects(storeVoiceCall(currentCall), /disabled/);
    process.env.VERCEL_ENV = "unexpected";
    assert.equal((await settingsRoute.GET()).status, 404);
    console.log("Voice receptionist preview storage and admin tests passed.");
  } finally {
    for (const [name, value] of [
      ["VERCEL_ENV", old.vercel],
      ["VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY", old.flag],
      ["VOICE_RECEPTIONIST_CALL_HASH_KEY", old.hash],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
