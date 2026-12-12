import WebSocket from "ws";
import { getOpenAIClient } from "@/lib/openai-client";
import { isVoiceAdminStorageAvailable } from "@/lib/voice-receptionist/admin-settings";

/** Not started by the application; connecting requires separate preview approval. */
export function connectVoiceRealtime(): WebSocket {
  if (!isVoiceAdminStorageAvailable() || process.env.VOICE_RECEPTIONIST_PREVIEW_REALTIME_ENABLED !== "true") {
    throw new Error("Voice preview realtime is disabled.");
  }
  const model = process.env.VOICE_RECEPTIONIST_REALTIME_MODEL;
  if (!model || !/^[a-z0-9][a-z0-9._-]{0,79}$/.test(model)) {
    throw new Error("Voice realtime model is not configured.");
  }
  const client = getOpenAIClient();
  if (!client?.apiKey) throw new Error("Voice realtime provider is not configured.");
  const url = new URL("wss://api.openai.com/v1/realtime");
  url.searchParams.set("model", model);
  return new WebSocket(url, {
    headers: { Authorization: `Bearer ${client.apiKey}` },
    handshakeTimeout: 10000,
    maxPayload: 65536,
    perMessageDeflate: false,
  });
}
