import { ReceptionistMediaBridge } from "@/lib/voice-receptionist/media-bridge";
import { verifyVoiceStreamTicket } from "@/lib/voice-receptionist/stream-ticket";
import { verifyTwilioFormSignature } from "@/lib/voice-receptionist/twilio-adapter";

export interface StreamAdmissionConfig {
  accountSid: string;
  streamUrl: string;
  handshakeUrl: string;
  signingSecret: string;
  signingAlgorithm: "HMAC_SHA1" | "HMAC_SHA256";
  streamTicketKey: string;
}

export interface StreamAdmissionDependencies {
  now: () => number;
  claim: (reservationId: string, callSid: string) => Promise<boolean>;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function validConfig(config: StreamAdmissionConfig): boolean {
  try {
    const stream = new URL(config.streamUrl);
    const handshake = new URL(config.handshakeUrl);
    return /^AC[a-fA-F0-9]{32}$/.test(config.accountSid) &&
      config.signingSecret.length >= 32 && config.signingSecret.length <= 256 &&
      (config.signingAlgorithm === "HMAC_SHA1" || config.signingAlgorithm === "HMAC_SHA256") &&
      /^[a-f0-9]{64}$/i.test(config.streamTicketKey) &&
      stream.protocol === "wss:" && handshake.protocol === "https:" &&
      !stream.username && !stream.password && !stream.search && !stream.hash &&
      !handshake.username && !handshake.password && !handshake.search && !handshake.hash &&
      stream.host === handshake.host && stream.pathname === handshake.pathname;
  } catch {
    return false;
  }
}

/**
 * No socket is opened here. A future host must authenticate the handshake,
 * claim the reservation, enforce the deadline and only then open the model.
 */
export async function admitVoiceStream(
  signature: string,
  requestPath: string,
  connectedEvent: unknown,
  startEvent: unknown,
  config: StreamAdmissionConfig,
  dependencies: StreamAdmissionDependencies,
) {
  if (!validConfig(config)) throw new Error("InvalidVoiceStreamConfiguration");
  if (requestPath !== new URL(config.streamUrl).pathname) return null;
  if (!verifyTwilioFormSignature(
    config.handshakeUrl, new URLSearchParams(), signature, config.signingSecret, config.signingAlgorithm,
  )) return null;
  const event = record(startEvent);
  const start = record(event?.start);
  const parameters = record(start?.customParameters);
  if (typeof parameters?.ticket !== "string" || start?.accountSid !== config.accountSid ||
      typeof event?.streamSid !== "string" || !/^MZ[a-fA-F0-9]{32}$/.test(event.streamSid)) return null;
  const ticket = verifyVoiceStreamTicket(parameters.ticket, config.streamTicketKey, dependencies.now());
  if (!ticket || start?.callSid !== ticket.callSid) return null;
  const bridge = new ReceptionistMediaBridge({
    callSid: ticket.callSid, streamSid: event.streamSid, role: ticket.role, callerConsented: true,
  });
  if (bridge.onTwilio(connectedEvent).length || bridge.onTwilio(startEvent).length) return null;
  if (!(await dependencies.claim(ticket.reservationId, ticket.callSid))) return null;
  if (!verifyVoiceStreamTicket(parameters.ticket, config.streamTicketKey, dependencies.now())) return null;
  return {
    bridge, callSid: ticket.callSid, role: ticket.role,
    reservationId: ticket.reservationId, deadlineAt: ticket.deadlineAt,
  };
}
