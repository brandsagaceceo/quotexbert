import assert from "node:assert/strict";
import { resolveRequestedConversation } from "../lib/conversations/requested-conversation";

const conversations = [{ id: "owned", title: "Kitchen" }];
assert.deepEqual(resolveRequestedConversation("", conversations), { requested: false });
assert.deepEqual(resolveRequestedConversation("?conversationId=owned", conversations), {
  requested: true,
  conversation: conversations[0],
});
assert.deepEqual(resolveRequestedConversation("?conversationId=other", conversations), {
  requested: true,
  conversation: null,
});
assert.deepEqual(resolveRequestedConversation("?conversationId=", conversations), {
  requested: true,
  conversation: null,
});
console.log("Conversation deep-link checks passed.");
