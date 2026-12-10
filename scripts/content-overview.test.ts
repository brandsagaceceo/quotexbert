import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ContentOverview } from "../components/admin/ContentOverview";

const article = (id: string, status: string, authorized: boolean | null, scheduledFor: string | null = null) => ({
  id,
  title: id,
  status,
  scheduledFor,
  autoScheduleAuthorized: authorized,
});
const html = renderToStaticMarkup(React.createElement(ContentOverview, {
  posts: [
    { id: "feed-scheduled", title: "Feed scheduled", status: "scheduled", scheduledFor: "2026-12-11T14:00:00Z" },
    { id: "feed-invalid", title: "Feed invalid", status: "scheduled", scheduledFor: null },
  ],
  products: [
    { id: "product", name: "Pending product", editorialStatus: "pending" },
    { id: "approved-product", name: "Approved product", editorialStatus: "approved" },
  ],
  proposals: [{ id: "proposal", article: { title: "Kitchen guide" } }],
  proposalError: null,
  bundles: [
    { id: "waiting", status: "pending_review", shareTitle: "Cabinet draft", product: null, post: null },
    { id: "fallback", status: "pending_review", shareTitle: null, product: { name: "Verified cabinet" }, post: null },
    { id: "already-linked", status: "pending_review", shareTitle: "Already linked", product: null, post: { id: "post" } },
    { id: "linked", status: "post_pending_review", shareTitle: "Linked draft", product: null, post: { id: "post" } },
    { id: "published-bundle", status: "published", shareTitle: "Published bundle", product: null, post: { id: "published-post" } },
  ],
  articles: [
    article("draft", "draft", false),
    article("needs-authorization", "approved", false),
    article("unknown-authorization", "approved", null),
    article("scheduled", "approved", true, "2026-12-11T15:00:00Z"),
    article("missing-date", "approved", true),
    article("published", "published", false),
  ],
  error: null,
}));
const review = html.slice(html.indexOf("Schedule review"), html.indexOf(">Scheduled<"));
const awaiting = html.slice(html.indexOf("Awaiting review"), html.indexOf("Schedule review"));
const scheduled = html.slice(html.indexOf(">Scheduled<"), html.indexOf(">Published<"));
assert.match(review, /needs-authorization/);
assert.match(review, /unknown-authorization.*authorization unavailable/);
assert.match(review, /Feed invalid.*scheduled time unavailable/);
assert.match(review, /missing-date.*scheduled time unavailable/);
assert.doesNotMatch(review, /Blog: scheduled/);
assert.match(scheduled, /Blog: scheduled/);
assert.match(scheduled, /2026-12-11 15:00:00 UTC/);
assert.match(scheduled, /Feed scheduled.*2026-12-11 14:00:00 UTC/);
assert.doesNotMatch(scheduled, /missing-date|Feed invalid/);
assert.doesNotMatch(scheduled, /needs-authorization|unknown-authorization/);
assert.match(awaiting, /Curated draft: Cabinet draft/);
assert.match(awaiting, /href="#product-approval">Product: Pending product/);
assert.match(awaiting, /href="\/admin\/blog\/seo#guide-updates">Guide update: Kitchen guide/);
assert.doesNotMatch(html, /Approved product/);
assert.match(awaiting, /href="#content-bundles">Curated draft: Verified cabinet/);
assert.doesNotMatch(html, /Already linked/);
assert.doesNotMatch(html, /Linked draft/);
assert.doesNotMatch(html, /Published bundle/);
console.log("Content overview schedule classification tests passed");
