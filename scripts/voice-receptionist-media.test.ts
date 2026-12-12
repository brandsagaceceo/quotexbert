import assert from "node:assert/strict";
import { ReceptionistMediaBridge } from "../lib/voice-receptionist/media-bridge";
import { buildReceptionistPrompt } from "../lib/voice-receptionist/assistant";

const callSid = `CA${"1".repeat(32)}`;
const streamSid = `MZ${"2".repeat(32)}`;
const options = { callSid, streamSid, role: "homeowner" as const, callerConsented: true };
const connected = { event: "connected", protocol: "Call", version: "1.0.0" };
const start = {
  event: "start",
  sequenceNumber: "1",
  streamSid,
  start: { callSid, streamSid, mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000, channels: 1 } },
};
const ready = {
  type: "session.updated",
  session: {
    type: "realtime", instructions: buildReceptionistPrompt("homeowner"), output_modalities: ["audio"],
    audio: { input: { format: { type: "audio/pcmu" }, turn_detection: { type: "server_vad", create_response: true, interrupt_response: true } }, output: { format: { type: "audio/pcmu" } } }, tools: [],
  },
};
const audio = Buffer.alloc(160, 127).toString("base64");
const input = { event: "media", sequenceNumber: "2", streamSid, media: { track: "inbound", payload: audio } };
const output = { type: "response.output_audio.delta", response_id: "response-1", item_id: "item-1", content_index: 0, delta: audio };

assert.throws(() => new ReceptionistMediaBridge({ ...options, callerConsented: false }));
assert.throws(() => new ReceptionistMediaBridge({ ...options, callSid: "invalid" }));
const bridge = new ReceptionistMediaBridge(options);
assert.deepEqual(bridge.onTwilio(connected), []);
assert.deepEqual(bridge.onTwilio(start), []);
assert.deepEqual(bridge.onTwilio(input), []);
const init = bridge.onRealtime({ type: "session.created" });
assert.equal(init[0]?.destination, "realtime");
if (!init[0] || init[0].destination !== "realtime") throw new Error("Missing session update.");
const session = init[0].message.session;
assert.ok(session && typeof session === "object");
assert.match(JSON.stringify(session), /unauthenticated caller/);
assert.deepEqual(bridge.onRealtime(ready), [
  { destination: "realtime", message: { type: "input_audio_buffer.append", audio } },
]);
assert.deepEqual(bridge.onTwilio({ ...input, sequenceNumber: "3" }), [
  { destination: "realtime", message: { type: "input_audio_buffer.append", audio } },
]);
bridge.onRealtime({ type: "response.created", response: { id: "response-1" } });
const first = bridge.onRealtime(output);
assert.deepEqual(first, [
  { destination: "twilio", message: { event: "media", streamSid, media: { payload: audio } } },
  { destination: "twilio", message: { event: "mark", streamSid, mark: { name: "audio-1" } } },
]);
assert.deepEqual(bridge.onTwilio({ event: "mark", sequenceNumber: "4", streamSid, mark: { name: "audio-1" } }), []);
bridge.onRealtime(output);
assert.deepEqual(bridge.onRealtime({ type: "input_audio_buffer.speech_started" }), [
  { destination: "twilio", message: { event: "clear", streamSid } },
  { destination: "realtime", message: {
    type: "conversation.item.truncate", item_id: "item-1", content_index: 0, audio_end_ms: 20,
  } },
]);
assert.deepEqual(bridge.onRealtime(output), []);
assert.deepEqual(bridge.onTwilio({ event: "mark", sequenceNumber: "5", streamSid, mark: { name: "audio-2" } }), []);
bridge.onRealtime({ type: "response.done", response: { id: "response-1", status: "cancelled" } });
bridge.onRealtime({ type: "response.created", response: { id: "response-2" } });
assert.equal(bridge.onRealtime({ ...output, response_id: "response-2", item_id: "item-2" }).length, 2);
assert.deepEqual(bridge.onTwilio({ event: "stop", sequenceNumber: "6", streamSid }), [{ destination: "close", reason: "Call ended." }]);
assert.deepEqual(bridge.onTwilio(input), []);

const wrongStream = new ReceptionistMediaBridge(options);
wrongStream.onTwilio(connected);
assert.equal(wrongStream.onTwilio({ ...start, streamSid: "wrong" })[0]?.destination, "close");
const wrongConfig = new ReceptionistMediaBridge(options);
wrongConfig.onRealtime({ type: "session.created" });
assert.equal(wrongConfig.onRealtime({ ...ready, session: { tools: [] } })[0]?.destination, "close");
const toolsEnabled = new ReceptionistMediaBridge(options);
toolsEnabled.onRealtime({ type: "session.created" });
assert.equal(toolsEnabled.onRealtime({ ...ready, session: { ...ready.session, tools: [{}] } })[0]?.destination, "close");
const malformed = new ReceptionistMediaBridge(options);
malformed.onTwilio(connected);
malformed.onTwilio(start);
assert.equal(malformed.onTwilio({ ...input, media: { ...input.media, payload: "bad!" } })[0]?.destination, "close");
const overBuffer = new ReceptionistMediaBridge(options);
overBuffer.onTwilio(connected);
overBuffer.onTwilio(start);
for (let index = 0; index < 250; index++) {
  assert.deepEqual(overBuffer.onTwilio({ ...input, sequenceNumber: String(index + 2) }), []);
}
assert.equal(overBuffer.onTwilio({ ...input, sequenceNumber: "252" })[0]?.destination, "close");
const overlap = new ReceptionistMediaBridge(options);
overlap.onTwilio(connected);
overlap.onTwilio(start);
overlap.onRealtime({ type: "session.created" });
overlap.onRealtime(ready);
overlap.onRealtime({ type: "response.created", response: { id: "response-1" } });
overlap.onRealtime(output);
assert.equal(overlap.onRealtime({ ...output, item_id: "item-2" })[0]?.destination, "close");
const replay = new ReceptionistMediaBridge(options);
replay.onTwilio(connected);
replay.onTwilio(start);
replay.onTwilio(input);
assert.equal(replay.onTwilio(input)[0]?.destination, "close");
const outOfOrder = new ReceptionistMediaBridge(options);
outOfOrder.onTwilio(connected);
outOfOrder.onTwilio(start);
outOfOrder.onRealtime({ type: "session.created" });
outOfOrder.onRealtime(ready);
outOfOrder.onRealtime({ type: "response.created", response: { id: "response-1" } });
outOfOrder.onRealtime(output);
outOfOrder.onRealtime(output);
assert.equal(outOfOrder.onTwilio({ event: "mark", sequenceNumber: "2", streamSid, mark: { name: "audio-2" } })[0]?.destination, "close");
const playback = new ReceptionistMediaBridge(options);
playback.onTwilio(connected);
playback.onTwilio(start);
playback.onRealtime({ type: "session.created" });
playback.onRealtime(ready);
playback.onRealtime({ type: "response.created", response: { id: "response-1" } });
playback.onRealtime(output);
playback.onRealtime({ type: "response.output_audio.done", item_id: "item-1" });
playback.onTwilio({ event: "mark", sequenceNumber: "2", streamSid, mark: { name: "audio-1" } });
assert.deepEqual(playback.onRealtime({ type: "input_audio_buffer.speech_started" }), []);
assert.equal(playback.onRealtime({ type: "response.done", response: { status: "failed" } })[0]?.destination, "close");
const earlyInterrupt = new ReceptionistMediaBridge(options);
earlyInterrupt.onTwilio(connected);
earlyInterrupt.onTwilio(start);
earlyInterrupt.onRealtime({ type: "session.created" });
earlyInterrupt.onRealtime(ready);
earlyInterrupt.onRealtime({ type: "response.created", response: { id: "response-1" } });
assert.deepEqual(earlyInterrupt.onRealtime({ type: "input_audio_buffer.speech_started" }), []);
assert.deepEqual(earlyInterrupt.onRealtime(output), [{
  destination: "realtime", message: {
    type: "conversation.item.truncate", item_id: "item-1", content_index: 0, audio_end_ms: 0,
  },
}]);
assert.deepEqual(earlyInterrupt.onRealtime(output), []);
console.log("Voice receptionist media bridge protocol tests passed.");
