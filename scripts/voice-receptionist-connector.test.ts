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

let connected: { url: string; authorization: string } | null = null;
mock("ws", {
  __esModule: true,
  default: class {
    constructor(url: URL, options: { headers: { Authorization: string } }) {
      connected = { url: url.toString(), authorization: options.headers.Authorization };
    }
  },
});
mock("@/lib/openai-client", { getOpenAIClient: () => ({ apiKey: "fictional-test-key" }) });
const { connectVoiceRealtime } = require("../lib/voice-receptionist/realtime-connector") as typeof import("../lib/voice-receptionist/realtime-connector");

const previous = {
  vercel: process.env.VERCEL_ENV,
  storage: process.env.VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY,
  enabled: process.env.VOICE_RECEPTIONIST_PREVIEW_REALTIME_ENABLED,
  model: process.env.VOICE_RECEPTIONIST_REALTIME_MODEL,
};
try {
  process.env.VERCEL_ENV = "preview";
  process.env.VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY = "true";
  delete process.env.VOICE_RECEPTIONIST_PREVIEW_REALTIME_ENABLED;
  assert.throws(() => connectVoiceRealtime(), /disabled/);
  process.env.VOICE_RECEPTIONIST_PREVIEW_REALTIME_ENABLED = "true";
  process.env.VOICE_RECEPTIONIST_REALTIME_MODEL = "invalid model!";
  assert.throws(() => connectVoiceRealtime(), /model/);
  process.env.VOICE_RECEPTIONIST_REALTIME_MODEL = "gpt-realtime-example";
  connectVoiceRealtime();
  assert.deepEqual(connected, {
    url: "wss://api.openai.com/v1/realtime?model=gpt-realtime-example",
    authorization: "Bearer fictional-test-key",
  });
  process.env.VERCEL_ENV = "production";
  assert.throws(() => connectVoiceRealtime(), /disabled/);
  console.log("Voice receptionist preview realtime connector tests passed.");
} finally {
  for (const [name, value] of [
    ["VERCEL_ENV", previous.vercel],
    ["VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY", previous.storage],
    ["VOICE_RECEPTIONIST_PREVIEW_REALTIME_ENABLED", previous.enabled],
    ["VOICE_RECEPTIONIST_REALTIME_MODEL", previous.model],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}
