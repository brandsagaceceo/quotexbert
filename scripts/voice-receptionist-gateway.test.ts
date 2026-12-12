import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { type AddressInfo } from "node:net";
import WebSocket, { WebSocketServer } from "ws";
import { createVoiceGatewayServer } from "../lib/voice-receptionist/gateway-server";
import type { VoiceInboundConfig } from "../lib/voice-receptionist/inbound";

const config: VoiceInboundConfig = {
  accountSid: `AC${"1".repeat(32)}`,
  destinationNumber: "+14165550123",
  signingSecret: "fictional-signing-key-123456789012345",
  signingAlgorithm: "HMAC_SHA256",
  inboundUrl: "https://voice.example.test/inbound",
  consentUrl: "https://voice.example.test/consent",
  streamUrl: "wss://voice.example.test/media",
  streamTicketKey: "a".repeat(64),
  greeting: "Welcome.",
  privacyNotice: "Review the privacy notice.",
  maxDurationSeconds: 4,
  maximumCallUsdMicros: 50000,
};
const callSid = `CA${"2".repeat(32)}`;
const streamSid = `MZ${"3".repeat(32)}`;
const reservationId = `voice-budget-${"4".repeat(64)}`;
const audio = Buffer.alloc(160, 127).toString("base64");

function signature(url: string, values: Record<string, string>) {
  const payload = Object.keys(values).sort().reduce((text, key) => text + key + values[key], url);
  return createHmac("sha256", config.signingSecret).update(payload).digest("base64");
}

function waitForMessage(socket: WebSocket): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error("Timed out waiting for audio.")); }, 5000);
    const onMessage = (data: WebSocket.RawData) => {
      try {
        const event = JSON.parse(data.toString()) as Record<string, unknown>;
        if (event.event === "media") { cleanup(); resolve(event); }
      } catch (error) { cleanup(); reject(error); }
    };
    const onClose = () => { cleanup(); reject(new Error("Socket closed before audio.")); };
    const cleanup = () => { clearTimeout(timer); socket.off("message", onMessage); socket.off("close", onClose); };
    socket.on("message", onMessage);
    socket.on("close", onClose);
  });
}

async function main() {
  const upstream = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await once(upstream, "listening");
  const upstreamPort = (upstream.address() as AddressInfo).port;
  let upstreamConnections = 0;
  let claimed = false;
  let reservations = 0;
  let savedCallbacks = 0;
  let simulateBackpressure = false;
  upstream.on("connection", (peer) => {
    upstreamConnections++;
    peer.send(JSON.stringify({ type: "session.created" }));
    peer.on("message", (data) => {
      const event = JSON.parse(data.toString()) as { type: string; session?: unknown; audio?: string };
      if (event.type === "session.update") peer.send(JSON.stringify({ type: "session.updated", session: event.session }));
      if (event.type === "input_audio_buffer.append") {
        assert.equal(event.audio, audio);
        peer.send(JSON.stringify({ type: "response.created", response: { id: "response-1" } }));
        peer.send(JSON.stringify({
          type: "response.output_audio.delta", response_id: "response-1",
          item_id: "item-1", content_index: 0, delta: audio,
        }));
      }
    });
  });
  const gateway = createVoiceGatewayServer({
    inbound: config,
    admission: {
      accountSid: config.accountSid, streamUrl: config.streamUrl,
      handshakeUrl: "https://voice.example.test/media",
      signingSecret: config.signingSecret, signingAlgorithm: config.signingAlgorithm,
      streamTicketKey: config.streamTicketKey,
    },
  }, {
    inbound: {
      now: Date.now,
      reserve: async () => {
        reservations++;
        return { reserved: true, reservationId };
      },
      storeCallback: async (call) => {
        assert.equal(call.callSid, `CA${"5".repeat(32)}`);
        assert.equal(call.callbackNumber, "+14165550123");
        assert.equal(call.callbackConsent, true);
        assert.equal(call.summary, null);
        savedCallbacks++;
      },
    },
    admission: {
      now: Date.now,
      claim: async (id, call) => {
        assert.equal(id, reservationId); assert.equal(call, callSid);
        if (claimed) return false;
        claimed = true;
        return true;
      },
    },
    connectRealtime: () => {
      const socket = new WebSocket(`ws://127.0.0.1:${upstreamPort}`);
      if (simulateBackpressure) Object.defineProperty(socket, "bufferedAmount", { get: () => 262145 });
      return socket;
    },
  });
  gateway.listen(0, "127.0.0.1");
  await once(gateway, "listening");
  const port = (gateway.address() as AddressInfo).port;
  let phone: WebSocket | null = null;
  let replay: WebSocket | null = null;
  let overloaded: WebSocket | null = null;
  try {
    const callbackForm = {
      AccountSid: config.accountSid, CallSid: `CA${"5".repeat(32)}`,
      To: config.destinationNumber, From: "+14165550123",
    };
    const post = (url: string, values: Record<string, string>) => {
      const target = new URL(url);
      return fetch(`http://127.0.0.1:${port}${target.pathname}${target.search}`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": signature(url, values) },
        body: new URLSearchParams(values),
      });
    };
    const callbackIntro = await (await post(config.inboundUrl, callbackForm)).text();
    const callbackChoice = /action="([^"]+)"/.exec(callbackIntro)?.[1];
    assert.ok(callbackChoice);
    const callbackMenu = await (await post(callbackChoice, { ...callbackForm, Digits: "3" })).text();
    const callbackAction = /action="([^"]+)"/.exec(callbackMenu)?.[1]?.replace(/&amp;/g, "&");
    assert.ok(callbackAction);
    assert.equal(savedCallbacks, 0);
    const callbackResult = await (await post(callbackAction, { ...callbackForm, Digits: "2" })).text();
    assert.match(callbackResult, /request was saved for staff review/);
    assert.equal(savedCallbacks, 1);
    assert.equal(upstreamConnections, 0);
    const form = { AccountSid: config.accountSid, CallSid: callSid, To: config.destinationNumber };
    const incoming = await fetch(`http://127.0.0.1:${port}/inbound`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": signature(config.inboundUrl, form) },
      body: new URLSearchParams(form),
    });
    const intro = await incoming.text();
    const action = /action="([^"]+)"/.exec(intro)?.[1];
    assert.ok(action);
    const values = { ...form, Digits: "1" };
    const actionUrl = new URL(action);
    const consent = await fetch(`http://127.0.0.1:${port}${actionUrl.pathname}${actionUrl.search}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": signature(action, values) },
      body: new URLSearchParams(values),
    });
    const ticket = /name="ticket" value="([^"]+)"/.exec(await consent.text())?.[1];
    assert.ok(ticket);
    assert.equal(reservations, 2);
    const headers = { "x-twilio-signature": signature("https://voice.example.test/media", {}) };
    const openPhone = async () => {
      const client = new WebSocket(`ws://127.0.0.1:${port}/media`, { headers });
      await once(client, "open");
      client.send(JSON.stringify({ event: "connected", protocol: "Call", version: "1.0.0" }));
      client.send(JSON.stringify({
        event: "start", sequenceNumber: "1", streamSid,
        start: {
          callSid, streamSid, accountSid: config.accountSid,
          mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000, channels: 1 },
          customParameters: { ticket },
        },
      }));
      return client;
    };
    phone = await openPhone();
    const heard = waitForMessage(phone);
    phone.send(JSON.stringify({ event: "media", sequenceNumber: "2", streamSid, media: { track: "inbound", payload: audio } }));
    assert.deepEqual((await heard).media, { payload: audio });
    assert.equal(upstreamConnections, 1);
    replay = await openPhone();
    await once(replay, "close");
    assert.equal(upstreamConnections, 1);
    claimed = false;
    simulateBackpressure = true;
    overloaded = await openPhone();
    await once(overloaded, "close");
    assert.equal(upstreamConnections, 2);
    await once(phone, "close");
    assert.equal(upstreamConnections, 2);
    console.log("Voice receptionist loopback gateway test passed.");
  } finally {
    if (phone && phone.readyState !== WebSocket.CLOSED) phone.terminate();
    if (replay && replay.readyState !== WebSocket.CLOSED) replay.terminate();
    if (overloaded && overloaded.readyState !== WebSocket.CLOSED) overloaded.terminate();
    for (const peer of upstream.clients) peer.terminate();
    gateway.closeAllConnections();
    await new Promise<void>((resolve, reject) => gateway.close((error) => error ? reject(error) : resolve()));
    await new Promise<void>((resolve, reject) => upstream.close((error) => error ? reject(error) : resolve()));
  }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
