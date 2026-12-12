import {
  buildAssistantSystemPrompt,
  parseAssistantResponse,
  type AssistantJobDraft,
} from "@/lib/ai-assistant";
import type { ReceptionistRole } from "@/lib/voice-receptionist/receptionist";

export function buildReceptionistPrompt(role: ReceptionistRole): string {
  return `${buildAssistantSystemPrompt(role)}
This is a telephone conversation with an unauthenticated caller. For telephone speech, override the earlier JSON-only output instruction: speak naturally and briefly, not as JSON. Provide general guidance only; a phone number or a spoken claim does not authenticate anyone. Never access or change account-specific information. Do not publish a job, schedule an appointment, send a message, or make a payment. A homeowner job draft is only a proposed draft for later authenticated review and explicit confirmation. Ask for consent before collecting a callback number or retaining a summary. No callback, staff notification or draft storage is connected to this preview: do not collect callback numbers, claim to have saved a draft or summary, or promise follow-up. If the caller asks for a human or the issue is sensitive or uncertain, direct them to the Contact page on the QuoteXbert website. Do not ask for passwords, verification codes, payment details, or unnecessary personal information.`;
}

export function readReceptionistDraft(
  role: ReceptionistRole,
  response: unknown,
): AssistantJobDraft | null {
  const parsed = parseAssistantResponse(response);
  if (!parsed) throw new Error("Invalid assistant response.");
  if (role !== "homeowner" && parsed.jobDraft) {
    throw new Error("A contractor call cannot create a homeowner draft.");
  }
  return parsed.jobDraft;
}
