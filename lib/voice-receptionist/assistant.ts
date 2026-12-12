import {
  buildAssistantSystemPrompt,
  parseAssistantResponse,
  type AssistantJobDraft,
} from "@/lib/ai-assistant";
import type { ReceptionistRole } from "@/lib/voice-receptionist/receptionist";

export function buildReceptionistPrompt(role: ReceptionistRole): string {
  return `${buildAssistantSystemPrompt(role)}
This is a telephone conversation with an unauthenticated caller. Provide general guidance only; a phone number or a spoken claim does not authenticate anyone. Never access or change account-specific information. Do not publish a job, schedule an appointment, send a message, or make a payment. A homeowner job draft is only a proposed draft for later authenticated review and explicit confirmation. Ask for consent before collecting a callback number or retaining a summary. If the caller asks for a human or the issue is sensitive or uncertain, offer human follow-up without claiming a callback has been scheduled. Do not ask for passwords, verification codes, payment details, or unnecessary personal information.`;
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
