import assert from "node:assert/strict";
import { buildAssistantSystemPrompt } from "../lib/ai-assistant";

const prompt = buildAssistantSystemPrompt("contractor");
assert.match(prompt, /one-use, expire after 24 hours, and must be shared manually/);
assert.match(prompt, /private customer projects can be managed from the customer record/i);
assert.match(prompt, /quoted value is a planning amount, not a quote document or received revenue/i);
assert.match(prompt, /customer follow-up reminders, when enabled, are in-app reminders to the contractor/i);
assert.match(prompt, /private customer appointment can optionally be linked to that customer's private project/i);
assert.match(prompt, /manually checked queue; when enabled, a scheduled check can also create an in-app reminder/);
assert.match(prompt, /rescheduling a private customer appointment clears its recorded confirmation/i);
assert.match(prompt, /manually share a short-lived customer confirmation link/i);
assert.match(prompt, /browser text recognition may suggest labelled fields, but requires review/i);
assert.match(prompt, /paste text recognized by their device for local suggestions and review/i);
assert.match(prompt, /dated private customer notes can be added or deleted/i);
assert.match(prompt, /receipt photos are enabled for assigned jobs or private projects/i);
assert.match(prompt, /paid AI receipt extraction is not available/i);
assert.match(prompt, /never claim they are enabled or take actions on the user's behalf/i);
console.log("Contractor office assistant guidance checks passed");
