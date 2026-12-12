import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { admitVoiceStream } from "../lib/voice-receptionist/stream-admission";
import { createVoiceStreamTicket } from "../lib/voice-receptionist/stream-ticket";

const config = {
  accountSid: `AC${"1".repeat(32)}`,
  streamUrl: "wss://voice.example.test/media",
  handshakeUrl: "https://voice.example.test/media",
  signingSecret: "fictional-signing-key-123456789012345",
  signingAlgorithm: "HMAC_SHA256" as const,
  streamTicketKey: "a".repeat(64),
};
const callSid = `CA${"2".repeat(32)}`;
const streamSid = `MZ${"3".repeat(32)}`;
const reservationId = `voice-budget-${"4".repeat(64)}`;
const ticket = createVoiceStreamTicket({
  callSid, reservationId, role: "homeowner", issuedAt: 1000000, deadlineAt: 1300000,
}, config.streamTicketKey);
const signature = createHmac("sha256", config.signingSecret).update(config.handshakeUrl).digest("base64");
const connected = { event: "connected", protocol: "Call", version: "1.0.0" };
const start = {
  event: "start", sequenceNumber: "1", streamSid,
  start: {
    callSid, streamSid, accountSid: config.accountSid,
    mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000, channels: 1 },
    customParameters: { ticket },
  },
};
let claimed = false;
let now = 1000001;
const dependencies = {
  now: () => now,
  claim: async (id: string, call: string) => {
    assert.equal(id, reservationId);
    assert.equal(call, callSid);
    if (claimed) return false;
    claimed = true;
    return true;
  },
};

async function main() {
  assert.equal(await admitVoiceStream("invalid", "/media", connected, start, config, dependencies), null);
  assert.equal(await admitVoiceStream(signature, "/other", connected, start, config, dependencies), null);
  assert.equal(await admitVoiceStream(signature, "/media", connected, {
    ...start, start: { ...start.start, accountSid: `AC${"f".repeat(32)}` },
  }, config, dependencies), null);
  assert.equal(await admitVoiceStream(signature, "/media", connected, {
    ...start, start: { ...start.start, callSid: `CA${"f".repeat(32)}` },
  }, config, dependencies), null);
  assert.equal(await admitVoiceStream(signature, "/media", connected, {
    ...start, streamSid: "invalid",
  }, config, dependencies), null);
  assert.equal(claimed, false);
  const admitted = await admitVoiceStream(signature, "/media", connected, start, config, dependencies);
  assert.ok(admitted);
  assert.equal(admitted.callSid, callSid);
  assert.equal(admitted.deadlineAt, 1300000);
  assert.equal(admitted.bridge.onRealtime({ type: "session.created" })[0]?.destination, "realtime");
  assert.equal(await admitVoiceStream(signature, "/media", connected, start, config, dependencies), null);
  now = 1060000;
  assert.equal(await admitVoiceStream(signature, "/media", connected, start, config, {
    ...dependencies, claim: async () => { throw new Error("Expired ticket was claimed"); },
  }), null);
  now = 1000001;
  assert.equal(await admitVoiceStream(signature, "/media", connected, start, config, {
    now: () => now,
    claim: async () => { now = 1060000; return true; },
  }), null);
  await assert.rejects(admitVoiceStream(signature, "/media", connected, start, {
    ...config, handshakeUrl: "https://other.example.test/media",
  }, dependencies), /InvalidVoiceStreamConfiguration/);
  console.log("Voice receptionist stream admission tests passed.");
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
