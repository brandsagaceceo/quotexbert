import assert from "node:assert/strict";
import { buildAssistantSystemPrompt } from "../lib/ai-assistant";

const prompt = buildAssistantSystemPrompt("contractor");
assert.match(prompt, /one-use, expire after 24 hours, and must be shared manually/);
assert.match(prompt, /manually checked queue; when enabled, a scheduled check can also create an in-app reminder/);
assert.match(prompt, /rescheduling a private customer appointment clears its recorded confirmation/i);
assert.match(prompt, /manually share a short-lived customer confirmation link/i);
assert.match(prompt, /browser text recognition may suggest labelled fields, but requires review/i);
assert.match(prompt, /paid AI receipt extraction is not available/i);
assert.match(prompt, /never claim they are enabled or take actions on the user's behalf/i);
console.log("Contractor office assistant guidance checks passed");
