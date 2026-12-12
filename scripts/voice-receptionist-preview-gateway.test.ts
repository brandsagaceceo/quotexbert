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

const reserve = () => undefined;
const claim = () => undefined;
const storeCallback = () => undefined;
const connectRealtime = () => undefined;
let created = 0;
mock("@/lib/voice-receptionist/budget", { reserveVoiceCallBudget: reserve, claimVoiceCallBudget: claim });
mock("@/lib/voice-receptionist/call-storage", { storeVoiceCall: storeCallback });
mock("@/lib/voice-receptionist/realtime-connector", { connectVoiceRealtime: connectRealtime });
mock("@/lib/voice-receptionist/gateway-server", {
  createVoiceGatewayServer: (_config: unknown, dependencies: {
    inbound: { reserve: unknown; storeCallback: unknown };
    admission: { claim: unknown };
    connectRealtime: unknown;
  }) => {
    created++;
    assert.equal(dependencies.inbound.reserve, reserve);
    assert.equal(dependencies.inbound.storeCallback, storeCallback);
    assert.equal(dependencies.admission.claim, claim);
    assert.equal(dependencies.connectRealtime, connectRealtime);
    return {};
  },
});
const { createPreviewVoiceGatewayServer } = require("../lib/voice-receptionist/preview-gateway") as typeof import("../lib/voice-receptionist/preview-gateway");

const previous = {
  vercel: process.env.VERCEL_ENV,
  storage: process.env.VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY,
  enabled: process.env.VOICE_RECEPTIONIST_GATEWAY_PREVIEW_ENABLED,
};
try {
  const config: Parameters<typeof createPreviewVoiceGatewayServer>[0] = {
    inbound: {
      accountSid: `AC${"1".repeat(32)}`, destinationNumber: "+14165550123",
      signingSecret: "fictional-signing-key-123456789012345", signingAlgorithm: "HMAC_SHA1",
      inboundUrl: "https://voice.example.test/inbound", consentUrl: "https://voice.example.test/consent",
      streamUrl: "wss://voice.example.test/media", streamTicketKey: "a".repeat(64),
      greeting: "Welcome.", privacyNotice: "Review the privacy notice.",
      maxDurationSeconds: 60, maximumCallUsdMicros: 50000,
    },
    admission: {
      accountSid: `AC${"1".repeat(32)}`, streamUrl: "wss://voice.example.test/media",
      handshakeUrl: "https://voice.example.test/media",
      signingSecret: "fictional-signing-key-123456789012345", signingAlgorithm: "HMAC_SHA1",
      streamTicketKey: "a".repeat(64),
    },
  };
  process.env.VERCEL_ENV = "preview";
  process.env.VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY = "true";
  delete process.env.VOICE_RECEPTIONIST_GATEWAY_PREVIEW_ENABLED;
  assert.throws(() => createPreviewVoiceGatewayServer(config), /disabled/);
  process.env.VOICE_RECEPTIONIST_GATEWAY_PREVIEW_ENABLED = "true";
  createPreviewVoiceGatewayServer(config);
  assert.equal(created, 1);
  process.env.VERCEL_ENV = "production";
  assert.throws(() => createPreviewVoiceGatewayServer(config), /disabled/);
  delete process.env.VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY;
  process.env.VERCEL_ENV = "preview";
  assert.throws(() => createPreviewVoiceGatewayServer(config), /disabled/);
  assert.equal(created, 1);
  console.log("Voice receptionist preview gateway wiring tests passed.");
} finally {
  for (const [name, value] of [
    ["VERCEL_ENV", previous.vercel],
    ["VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY", previous.storage],
    ["VOICE_RECEPTIONIST_GATEWAY_PREVIEW_ENABLED", previous.enabled],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}
