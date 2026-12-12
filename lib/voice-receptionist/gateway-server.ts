import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import WebSocket, { WebSocketServer, type RawData } from "ws";
import { handleVoiceInbound, type VoiceInboundConfig, type VoiceInboundDependencies } from "@/lib/voice-receptionist/inbound";
import { admitVoiceStream, type StreamAdmissionConfig, type StreamAdmissionDependencies } from "@/lib/voice-receptionist/stream-admission";
import { verifyTwilioFormSignature } from "@/lib/voice-receptionist/twilio-adapter";
import type { MediaBridgeAction } from "@/lib/voice-receptionist/media-bridge";

export interface GatewayConfig {
  inbound: VoiceInboundConfig;
  admission: StreamAdmissionConfig;
}

interface GatewayDependencies {
  inbound: VoiceInboundDependencies;
  admission: StreamAdmissionDependencies;
  connectRealtime: () => WebSocket;
}

function frameText(data: RawData, binary: boolean): string | null {
  if (binary) return null;
  const buffer = Buffer.isBuffer(data) ? data : Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data);
  if (buffer.length > 65536) return null;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
  catch { return null; }
}

function parseFrame(data: string): unknown {
  try { return JSON.parse(data); }
  catch { throw new Error("InvalidVoiceGatewayFrame"); }
}

function validateGatewayConfig(config: GatewayConfig) {
  const inbound = config.inbound;
  const admission = config.admission;
  const paths = [
    new URL(inbound.inboundUrl).pathname,
    new URL(inbound.consentUrl).pathname,
    new URL(inbound.streamUrl).pathname,
  ];
  if (new Set(paths).size !== paths.length ||
      inbound.streamUrl !== admission.streamUrl ||
      inbound.accountSid !== admission.accountSid ||
      inbound.signingSecret !== admission.signingSecret ||
      inbound.signingAlgorithm !== admission.signingAlgorithm ||
      inbound.streamTicketKey !== admission.streamTicketKey) {
    throw new Error("InvalidVoiceGatewayConfiguration");
  }
}

async function requestBody(request: IncomingMessage): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += buffer.length;
    if (length > 8192) return null;
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

async function respond(
  request: IncomingMessage, response: ServerResponse,
  config: GatewayConfig, dependencies: GatewayDependencies,
) {
  if (request.method !== "POST" || !request.url || !request.url.startsWith("/") || request.url.startsWith("//")) {
    response.writeHead(404).end();
    return;
  }
  const target = new URL(request.url, config.inbound.inboundUrl);
  const stage = target.pathname === new URL(config.inbound.inboundUrl).pathname
    ? "inbound"
    : target.pathname === new URL(config.inbound.consentUrl).pathname ? "consent" : null;
  if (!stage) { response.writeHead(404).end(); return; }
  const body = await requestBody(request);
  if (body === null) { response.writeHead(413).end(); return; }
  const headers = new Headers();
  if (typeof request.headers["content-type"] === "string") headers.set("content-type", request.headers["content-type"]);
  if (typeof request.headers["x-twilio-signature"] === "string") headers.set("x-twilio-signature", request.headers["x-twilio-signature"]);
  const inboundRequest = new Request(target, { method: "POST", headers, body: new Uint8Array(body) });
  const result = await handleVoiceInbound(stage, inboundRequest, config.inbound, dependencies.inbound);
  response.writeHead(result.status, Object.fromEntries(result.headers.entries()));
  response.end(await result.text());
}

function attachMedia(
  socket: WebSocket,
  requestPath: string,
  signature: string,
  config: GatewayConfig,
  dependencies: GatewayDependencies,
) {
  let connected: unknown;
  let admissionStarted = false;
  let closed = false;
  let realtime: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => close(), 10000);
  let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
  let queuedBytes = 0;
  const queued: string[] = [];
  let bridge: Awaited<ReturnType<typeof admitVoiceStream>> = null;

  function close() {
    if (closed) return;
    closed = true;
    if (timer) clearTimeout(timer);
    if (deadlineTimer) clearTimeout(deadlineTimer);
    queued.length = 0;
    if (socket.readyState !== WebSocket.CLOSED) socket.terminate();
    if (realtime && realtime.readyState !== WebSocket.CLOSED) realtime.terminate();
  }

  function actions(items: MediaBridgeAction[]) {
    for (const action of items) {
      if (closed) return;
      if (action.destination === "close") {
        if (action.reason !== "Call ended.") console.error("[VOICE_GATEWAY] Media session closed:", action.reason);
        close();
        return;
      }
      const target = action.destination === "twilio" ? socket : realtime;
      if (!target || target.readyState !== WebSocket.OPEN) { close(); return; }
      const message = JSON.stringify(action.message);
      if (target.bufferedAmount + Buffer.byteLength(message) > 262144) { close(); return; }
      target.send(message, (error) => { if (error) close(); });
    }
  }

  function processInbound(text: string) {
    if (!bridge) { close(); return; }
    try { actions(bridge.bridge.onTwilio(parseFrame(text))); }
    catch { close(); }
  }

  socket.on("message", (data, binary) => {
    if (closed) return;
    const text = frameText(data, binary);
    if (text === null) { close(); return; }
    if (!connected) {
      try { connected = parseFrame(text); }
      catch { close(); }
      return;
    }
    if (!admissionStarted) {
      admissionStarted = true;
      let start: unknown;
      try { start = parseFrame(text); }
      catch { close(); return; }
      void admitVoiceStream(signature, requestPath, connected, start, config.admission, dependencies.admission)
        .then((result) => {
          if (closed || !result) { close(); return; }
          bridge = result;
          const remaining = result.deadlineAt - dependencies.admission.now();
          if (!Number.isSafeInteger(remaining) || remaining <= 0) { close(); return; }
          deadlineTimer = setTimeout(close, remaining);
          realtime = dependencies.connectRealtime();
          realtime.on("message", (frame, isBinary) => {
            const message = frameText(frame, isBinary);
            if (message === null || !bridge) { close(); return; }
            try { actions(bridge.bridge.onRealtime(parseFrame(message))); }
            catch { close(); }
          });
          realtime.on("error", close);
          realtime.on("close", close);
          realtime.on("open", () => {
            if (timer) { clearTimeout(timer); timer = null; }
            while (!closed && queued.length) {
              const next = queued.shift();
              if (next !== undefined) processInbound(next);
            }
            queuedBytes = 0;
          });
        })
        .catch(() => { console.error("[VOICE_GATEWAY] Stream admission failed"); close(); });
      return;
    }
    if (!realtime || realtime.readyState !== WebSocket.OPEN) {
      queuedBytes += Buffer.byteLength(text);
      if (queuedBytes > 65536 || queued.length >= 256) { close(); return; }
      queued.push(text);
      return;
    }
    processInbound(text);
  });
  socket.on("error", close);
  socket.on("close", close);
}

/** Returns a server but never listens or opens a provider connection itself. */
export function createVoiceGatewayServer(config: GatewayConfig, dependencies: GatewayDependencies) {
  validateGatewayConfig(config);
  const server = createServer((request, response) => {
    void respond(request, response, config, dependencies).catch((error: unknown) => {
      console.error("[VOICE_GATEWAY] Request failed", error instanceof Error ? error.name : "Error");
      if (!response.headersSent) response.writeHead(503);
      response.end();
    });
  });
  server.headersTimeout = 10000;
  server.requestTimeout = 15000;
  const sockets = new WebSocketServer({ noServer: true, clientTracking: false, maxPayload: 65536, perMessageDeflate: false });
  server.on("upgrade", (request, socket, head) => {
    const signature = request.headers["x-twilio-signature"];
    if (request.url !== new URL(config.inbound.streamUrl).pathname ||
        typeof signature !== "string" ||
        !verifyTwilioFormSignature(config.admission.handshakeUrl, new URLSearchParams(), signature,
          config.admission.signingSecret, config.admission.signingAlgorithm)) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request, socket, head, (media) => {
      attachMedia(media, request.url || "", signature, config, dependencies);
    });
  });
  return server;
}
