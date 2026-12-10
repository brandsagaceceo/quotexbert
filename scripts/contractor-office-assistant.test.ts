import assert from "node:assert/strict";
import { buildAssistantSystemPrompt } from "../lib/ai-assistant";

const prompt = buildAssistantSystemPrompt("contractor");
assert.match(prompt, /one-use, expire after 24 hours, and must be shared manually/);
assert.match(prompt, /manually checked queue, not automated reminders/);
assert.match(prompt, /rescheduling a private customer appointment clears its recorded confirmation/i);
assert.match(prompt, /receipt details are entered manually and AI extraction is not available/);
assert.match(prompt, /never claim they are enabled or take actions on the user's behalf/i);
console.log("Contractor office assistant guidance checks passed");
