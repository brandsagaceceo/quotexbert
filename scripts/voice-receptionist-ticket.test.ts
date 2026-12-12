import assert from "node:assert/strict";
import { createVoiceStreamTicket, verifyVoiceStreamTicket } from "../lib/voice-receptionist/stream-ticket";

const key = "a".repeat(64);
const input = {
  callSid: `CA${"1".repeat(32)}`,
  role: "homeowner" as const,
  reservationId: `voice-budget-${"2".repeat(64)}`,
  issuedAt: 1000000,
  deadlineAt: 1300000,
};
const token = createVoiceStreamTicket(input, key);
assert.deepEqual(verifyVoiceStreamTicket(token, key, 1000001), { ...input, expiresAt: 1060000 });
assert.equal(verifyVoiceStreamTicket(token, key, 1060000), null);
assert.equal(verifyVoiceStreamTicket(token, key, 999999), null);
assert.equal(verifyVoiceStreamTicket(token, "b".repeat(64), 1000001), null);
assert.equal(verifyVoiceStreamTicket(`${token}a`, key, 1000001), null);
assert.equal(verifyVoiceStreamTicket(token.replace(".", "a."), key, 1000001), null);
assert.throws(() => createVoiceStreamTicket(input, "weak"));
assert.throws(() => createVoiceStreamTicket({ ...input, deadlineAt: input.issuedAt }, key));
assert.throws(() => createVoiceStreamTicket({ ...input, callSid: "invalid" }, key));
const short = createVoiceStreamTicket({ ...input, deadlineAt: 1010000 }, key);
assert.equal(verifyVoiceStreamTicket(short, key, 1010000), null);
console.log("Voice receptionist stream ticket tests passed.");
