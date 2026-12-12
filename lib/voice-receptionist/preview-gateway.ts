import { isVoiceAdminStorageAvailable } from "@/lib/voice-receptionist/admin-settings";
import { claimVoiceCallBudget, reserveVoiceCallBudget } from "@/lib/voice-receptionist/budget";
import { storeVoiceCall } from "@/lib/voice-receptionist/call-storage";
import { createVoiceGatewayServer, type GatewayConfig } from "@/lib/voice-receptionist/gateway-server";
import { connectVoiceRealtime } from "@/lib/voice-receptionist/realtime-connector";

/** Builds a disabled-preview service only; it does not listen or start calls. */
export function createPreviewVoiceGatewayServer(config: GatewayConfig) {
  if (!isVoiceAdminStorageAvailable() || process.env.VOICE_RECEPTIONIST_GATEWAY_PREVIEW_ENABLED !== "true") {
    throw new Error("Voice preview gateway is disabled.");
  }
  return createVoiceGatewayServer(config, {
    inbound: { now: Date.now, reserve: reserveVoiceCallBudget, storeCallback: storeVoiceCall },
    admission: { now: Date.now, claim: claimVoiceCallBudget },
    connectRealtime: connectVoiceRealtime,
  });
}
