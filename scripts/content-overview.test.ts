import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ContentOverview } from "../components/admin/ContentOverview";

const article = (id: string, status: string, authorized: boolean | null) => ({
  id,
  title: id,
  status,
  scheduledFor: null,
  autoScheduleAuthorized: authorized,
});
const html = renderToStaticMarkup(React.createElement(ContentOverview, {
  posts: [],
  articles: [
    article("draft", "draft", false),
    article("needs-authorization", "approved", false),
    article("unknown-authorization", "approved", null),
    article("scheduled", "approved", true),
    article("published", "published", false),
  ],
  error: null,
}));
const review = html.slice(html.indexOf("Schedule review"), html.indexOf(">Scheduled<"));
const scheduled = html.slice(html.indexOf(">Scheduled<"), html.indexOf(">Published<"));
assert.match(review, /needs-authorization/);
assert.match(review, /unknown-authorization.*authorization unavailable/);
assert.doesNotMatch(review, /Blog: scheduled/);
assert.match(scheduled, /Blog: scheduled/);
assert.doesNotMatch(scheduled, /needs-authorization|unknown-authorization/);
console.log("Content overview schedule classification tests passed");
