import { buildReceptionistPrompt } from "@/lib/voice-receptionist/assistant";
import type { ReceptionistRole } from "@/lib/voice-receptionist/receptionist";

type JsonRecord = Record<string, unknown>;

export type MediaBridgeAction =
  | { destination: "twilio" | "realtime"; message: JsonRecord }
  | { destination: "close"; reason: string };

function record(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function audioBytes(value: unknown): number | null {
  if (
    typeof value !== "string" || value.length === 0 || value.length > 43692 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
  ) return null;
  const buffer = Buffer.from(value, "base64");
  return buffer.length > 0 && buffer.toString("base64") === value
    ? buffer.length
    : null;
}

/**
 * Protocol translation only. The caller must authenticate and authorize the
 * stream, obtain consent and reserve spending before opening any AI socket.
 * This class does not open sockets, persist data or enforce call duration.
 */
export class ReceptionistMediaBridge {
  private readonly callSid: string;
  private readonly streamSid: string;
  private readonly role: ReceptionistRole;
  private connected = false;
  private started = false;
  private lastSequence = 0;
  private sessionCreated = false;
  private sessionReady = false;
  private closed = false;
  private bufferedInput: string[] = [];
  private bufferedBytes = 0;
  private markNumber = 0;
  private currentItem: string | null = null;
  private currentItemDone = false;
  private activeResponse: string | null = null;
  private generatedBytes = 0;
  private playedBytes = 0;
  private pendingMarks = new Map<string, number>();
  private interruptedItems = new Set<string>();
  private interruptedResponses = new Set<string>();

  constructor(options: {
    callSid: string;
    streamSid: string;
    role: ReceptionistRole;
    callerConsented: boolean;
  }) {
    if (
      !/^CA[a-fA-F0-9]{32}$/.test(options.callSid) ||
      !/^MZ[a-fA-F0-9]{32}$/.test(options.streamSid) ||
      (options.role !== "homeowner" && options.role !== "contractor") ||
      options.callerConsented !== true
    ) throw new Error("A verified call, stream and explicit caller consent are required.");
    this.callSid = options.callSid;
    this.streamSid = options.streamSid;
    this.role = options.role;
  }

  private fail(reason: string): MediaBridgeAction[] {
    this.closed = true;
    this.bufferedInput = [];
    this.bufferedBytes = 0;
    this.pendingMarks.clear();
    return [{ destination: "close", reason }];
  }

  private flushInput(): MediaBridgeAction[] {
    if (!this.started || !this.sessionReady) return [];
    const actions: MediaBridgeAction[] = this.bufferedInput.map((audio) => ({
      destination: "realtime",
      message: { type: "input_audio_buffer.append", audio },
    }));
    this.bufferedInput = [];
    this.bufferedBytes = 0;
    return actions;
  }

  onTwilio(value: unknown): MediaBridgeAction[] {
    if (this.closed) return [];
    const event = record(value);
    if (!event || typeof event.event !== "string") return this.fail("Invalid telephony event.");
    if (event.event === "connected") {
      if (this.connected || event.protocol !== "Call" || event.version !== "1.0.0") {
        return this.fail("Invalid telephony connection.");
      }
      this.connected = true;
      return [];
    }
    if (
      typeof event.sequenceNumber !== "string" ||
      event.sequenceNumber !== String(this.lastSequence + 1)
    ) return this.fail("Invalid telephony event sequence.");
    this.lastSequence += 1;
    if (event.event === "start") {
      const start = record(event.start);
      const format = record(start?.mediaFormat);
      if (
        !this.connected || this.started || event.streamSid !== this.streamSid ||
        start?.streamSid !== this.streamSid || start?.callSid !== this.callSid ||
        format?.encoding !== "audio/x-mulaw" || format.sampleRate !== 8000 ||
        format.channels !== 1
      ) return this.fail("Invalid telephony stream.");
      this.started = true;
      return this.flushInput();
    }
    if (!this.started || event.streamSid !== this.streamSid) {
      return this.fail("Unrecognized telephony stream.");
    }
    if (event.event === "stop") return this.fail("Call ended.");
    if (event.event === "media") {
      const media = record(event.media);
      const bytes = audioBytes(media?.payload);
      if (media?.track !== "inbound" || bytes === null || typeof media.payload !== "string") {
        return this.fail("Invalid incoming audio.");
      }
      if (!this.sessionReady) {
        if (this.bufferedBytes + bytes > 40000) return this.fail("Audio startup buffer exceeded.");
        this.bufferedBytes += bytes;
        this.bufferedInput.push(media.payload);
        return [];
      }
      return [{ destination: "realtime", message: { type: "input_audio_buffer.append", audio: media.payload } }];
    }
    if (event.event === "mark") {
      const mark = record(event.mark);
      if (typeof mark?.name !== "string") return this.fail("Invalid playback marker.");
      const bytes = this.pendingMarks.get(mark.name);
      if (bytes !== undefined) {
        if (this.pendingMarks.keys().next().value !== mark.name) {
          return this.fail("Out-of-order playback marker.");
        }
        this.playedBytes = Math.max(this.playedBytes, bytes);
        this.pendingMarks.delete(mark.name);
        if (this.currentItemDone && this.pendingMarks.size === 0) this.currentItem = null;
      }
      return [];
    }
    if (event.event === "dtmf") return [];
    return this.fail("Unsupported telephony event.");
  }

  onRealtime(value: unknown): MediaBridgeAction[] {
    if (this.closed) return [];
    const event = record(value);
    if (!event || typeof event.type !== "string") return this.fail("Invalid realtime event.");
    if (event.type === "error") return this.fail("Realtime provider error.");
    if (event.type === "session.created") {
      if (this.sessionCreated) return this.fail("Duplicate realtime session.");
      this.sessionCreated = true;
      return [{
        destination: "realtime",
        message: {
          type: "session.update",
          session: {
            type: "realtime",
            output_modalities: ["audio"],
            instructions: buildReceptionistPrompt(this.role),
            audio: {
              input: { format: { type: "audio/pcmu" }, turn_detection: { type: "server_vad", create_response: true, interrupt_response: true } },
              output: { format: { type: "audio/pcmu" } },
            },
            tools: [],
          },
        },
      }];
    }
    if (event.type === "session.updated") {
      if (!this.sessionCreated || this.sessionReady) return this.fail("Invalid realtime session state.");
      const session = record(event.session);
      const audio = record(session?.audio);
      const input = record(audio?.input);
      const output = record(audio?.output);
      const turnDetection = record(input?.turn_detection);
      if (
        session?.type !== "realtime" ||
        session.instructions !== buildReceptionistPrompt(this.role) ||
        !Array.isArray(session.output_modalities) ||
        session.output_modalities.length !== 1 || session.output_modalities[0] !== "audio" ||
        record(input?.format)?.type !== "audio/pcmu" ||
        record(output?.format)?.type !== "audio/pcmu" ||
        turnDetection?.type !== "server_vad" ||
        turnDetection.create_response !== true || turnDetection.interrupt_response !== true ||
        !Array.isArray(session?.tools) || session.tools.length !== 0
      ) return this.fail("Realtime audio or tool configuration was not accepted.");
      this.sessionReady = true;
      return this.flushInput();
    }
    if (!this.sessionReady) return this.fail("Realtime session is not ready.");
    if (event.type === "response.created") {
      const response = record(event.response);
      if (typeof response?.id !== "string" || !response.id || this.activeResponse) {
        return this.fail("Invalid realtime response state.");
      }
      this.activeResponse = response.id;
      return [];
    }
    if (event.type === "response.output_audio.delta") {
      const bytes = audioBytes(event.delta);
      if (
        !this.started || bytes === null || typeof event.delta !== "string" ||
        typeof event.item_id !== "string" || !event.item_id || event.content_index !== 0 ||
        typeof event.response_id !== "string" || !event.response_id
      ) return this.fail("Invalid outgoing audio.");
      if (this.interruptedResponses.has(event.response_id)) {
        if (this.interruptedItems.has(event.item_id)) return [];
        if (this.interruptedItems.size >= 256) return this.fail("Too many interrupted responses.");
        this.interruptedItems.add(event.item_id);
        return [{ destination: "realtime", message: {
          type: "conversation.item.truncate",
          item_id: event.item_id,
          content_index: 0,
          audio_end_ms: 0,
        } }];
      }
      if (event.response_id !== this.activeResponse) return this.fail("Unrecognized realtime response.");
      if (this.interruptedItems.has(event.item_id)) return [];
      if (this.currentItem !== event.item_id) {
        if (this.pendingMarks.size > 0) return this.fail("Overlapping playback items.");
        this.currentItem = event.item_id;
        this.currentItemDone = false;
        this.generatedBytes = 0;
        this.playedBytes = 0;
      }
      if (this.pendingMarks.size >= 256) return this.fail("Playback buffer exceeded.");
      this.generatedBytes += bytes;
      const name = `audio-${++this.markNumber}`;
      this.pendingMarks.set(name, this.generatedBytes);
      return [
        { destination: "twilio", message: { event: "media", streamSid: this.streamSid, media: { payload: event.delta } } },
        { destination: "twilio", message: { event: "mark", streamSid: this.streamSid, mark: { name } } },
      ];
    }
    if (event.type === "response.output_audio.done") {
      if (event.item_id === this.currentItem) {
        this.currentItemDone = true;
        if (this.pendingMarks.size === 0) this.currentItem = null;
      }
      return [];
    }
    if (event.type === "response.done") {
      const response = record(event.response);
      if (response?.status === "failed") return this.fail("Realtime response failed.");
      if (typeof response?.id !== "string" || response.id !== this.activeResponse) {
        return this.fail("Invalid realtime response completion.");
      }
      this.activeResponse = null;
      return [];
    }
    if (event.type === "input_audio_buffer.speech_started") {
      if (this.activeResponse) {
        if (this.interruptedResponses.size >= 256) return this.fail("Too many interrupted responses.");
        this.interruptedResponses.add(this.activeResponse);
      }
      if (!this.currentItem) return [];
      const itemId = this.currentItem;
      if (this.interruptedItems.size >= 256) return this.fail("Too many interrupted responses.");
      this.interruptedItems.add(itemId);
      this.currentItem = null;
      this.pendingMarks.clear();
      return [
        { destination: "twilio", message: { event: "clear", streamSid: this.streamSid } },
        { destination: "realtime", message: {
          type: "conversation.item.truncate",
          item_id: itemId,
          content_index: 0,
          audio_end_ms: Math.floor(this.playedBytes / 8),
        } },
      ];
    }
    return [];
  }
}
