import assert from "node:assert/strict";
import { countUnreadMessages } from "../lib/homeowner-dashboard";

assert.equal(
  countUnreadMessages([{ unreadCount: 2 }, { unreadCount: 3 }]),
  5,
  "dashboard count includes unread messages from every inbox thread",
);
assert.equal(
  countUnreadMessages([
    { unreadCount: 0 },
    {},
    { unreadCount: null },
    { unreadCount: -1 },
  ]),
  0,
  "missing and invalid unread counts do not inflate the dashboard badge",
);

console.log("homeowner dashboard unread-count tests passed");
