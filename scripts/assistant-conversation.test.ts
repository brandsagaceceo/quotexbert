import assert from "node:assert/strict";
import test from "node:test";
import { buildAssistantHistory, buildAssistantProjectBrief, clearAssistantConversation, readAssistantConversation, saveAssistantConversation } from "../lib/assistant-conversation";
import { hasAssistantEstimatorHandoff, saveAssistantEstimatorHandoff, takeAssistantEstimatorHandoff, takeAssistantVisualizerHandoff } from "../lib/assistant-visualizer-handoff";

function storage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

test("conversation survives a reload in the same tab but is not restored to another account", () => {
  const session = storage();
  const conversation = {
    messages: [{ role: "user" as const, content: "Renovate my kitchen" }],
    notes: "Keep the existing layout",
    photos: ["/api/private-photo/one"],
    jobDraft: {
      id: "project-1", title: "Kitchen", description: "New cabinets", category: "kitchen",
      city: null, province: null, zipCode: null, budget: null, timeline: null,
      materials: [], photos: [],
    },
  };
  saveAssistantConversation(session, "owner-1", conversation);
  assert.deepEqual(readAssistantConversation(session, "owner-1"), conversation);
  assert.equal(readAssistantConversation(session, "owner-2"), null);
  assert.equal(readAssistantConversation(session, "owner-1"), null);
  saveAssistantConversation(session, "owner-1", conversation);
  clearAssistantConversation(session);
  assert.equal(readAssistantConversation(session, "owner-1"), null);
});

test("retains bounded project context and recent messages for the existing assistant", () => {
  const messages = Array.from({ length: 10 }, (_, index) => ({
    role: "user" as const, content: `Detail ${index}`,
  }));
  const history = buildAssistantHistory("Budget: $20,000", messages);
  assert.equal(history.length, 8);
  assert.match(history[0]?.content ?? "", /Budget: \$20,000/);
  assert.match(history[0]?.content ?? "", /Detail 0/);
  assert.equal(history[7]?.content, "Detail 9");
  assert.equal(buildAssistantProjectBrief("Layout unchanged", messages), "Layout unchanged\nDetail 4\nDetail 5\nDetail 6\nDetail 7\nDetail 8\nDetail 9");
});

test("estimator handoff is one-use, account-bound and independent of the visualizer", () => {
  const session = storage();
  assert.equal(hasAssistantEstimatorHandoff(session), false);
  saveAssistantEstimatorHandoff(session, "owner-1", "Kitchen scope", 1000);
  assert.equal(hasAssistantEstimatorHandoff(session), true);
  assert.deepEqual(takeAssistantVisualizerHandoff(session, "owner-1", 1001), { status: "missing" });
  assert.deepEqual(takeAssistantEstimatorHandoff(session, "owner-2", 1001), { status: "wrong_account" });
  assert.deepEqual(takeAssistantEstimatorHandoff(session, "owner-1", 1001), { status: "missing" });
  assert.equal(hasAssistantEstimatorHandoff(session), false);
  saveAssistantEstimatorHandoff(session, "owner-1", "Kitchen scope", 1000);
  assert.deepEqual(takeAssistantEstimatorHandoff(session, "owner-1", 1001), { status: "ready", description: "Kitchen scope" });
});
