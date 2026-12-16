import assert from "node:assert/strict";
import {
  findContactContentIssue,
  isOfficialInspirationPublisher,
  inspirationPublisherName,
  isApprovedAmazonCaUrl,
  isApprovedAmazonTrackingUrl,
  isSafeInspirationText,
} from "@/lib/inspiration/safety";
import { getInspirationPostImageHref } from "@/lib/inspiration/links";
import {
  canWriteInspirationContent,
  isInspirationFeedEnabled,
  isInspirationRoute,
} from "@/lib/inspiration/feature-flags";

process.env.INSPIRATION_FEED_ENABLED = "true";
process.env.ADMIN_EMAILS = "editor@quotexbert.com, publisher@quotexbert.com";
delete process.env.INSPIRATION_DATABASE_READY;
process.env.VERCEL_ENV = "production";
assert.equal(isInspirationFeedEnabled(), false);
assert.equal(canWriteInspirationContent(), false);
process.env.INSPIRATION_DATABASE_READY = "true";
assert.equal(isInspirationFeedEnabled(), true);
assert.equal(canWriteInspirationContent(), true);
process.env.INSPIRATION_FEED_ENABLED = "false";
assert.equal(isInspirationFeedEnabled(), false);

for (const path of [
  "/feed",
  "/feed/blocked",
  "/feed/creators/test",
  "/feed/test",
  "/admin/inspiration",
  "/api/admin/inspiration",
  "/api/admin/inspiration/posts/test/image",
  "/api/inspiration/blocks",
  "/api/inspiration/portfolio-options",
  "/api/inspiration/posts/test/image",
  "/api/blog/test/products",
]) {
  assert.equal(isInspirationRoute(path), true, `${path} must be gated`);
}
for (const path of ["/", "/blog/test", "/api/blog", "/admin", "/feedback"]) {
  assert.equal(
    isInspirationRoute(path),
    false,
    `${path} must remain accessible`,
  );
}

const unsafeTextCases = [
  ["email address", "Write to renovator@example.ca for details.", "email"],
  ["phone number", "Call 416-555-2182 today.", "phone"],
  ["phone with subscriber starting in one", "Call 416/555/1234.", "phone"],
  ["international phone number", "Call +44 20 7946 0958 for details.", "phone"],
  ["email after punctuation", "Email:person@example.invalid.", "email"],
  ["street address", "Visit 12 Oak Street for a tour.", "address"],
  ["disguised link", "See my page at example [dot] com.", "link"],
  ["newer website domain", "Visit oakandbeam.design for details.", "link"],
  [
    "off-platform request",
    "DM me on Instagram for a quote.",
    "contact_request",
  ],
  [
    "direct contractor hire request",
    "Hire the contractor directly for your renovation.",
    "contact_request",
  ],
  [
    "direct business contact request",
    "Contact this company directly to book a project.",
    "contact_request",
  ],
] as const;

for (const [label, text, issue] of unsafeTextCases) {
  assert.equal(
    findContactContentIssue(text),
    issue,
    `${label} should be rejected`,
  );
  assert.equal(
    isSafeInspirationText(text),
    false,
    `${label} should not be publishable`,
  );
}

assert.equal(
  isSafeInspirationText(
    "A bright kitchen with warm oak cabinets and durable porcelain flooring.",
  ),
  true,
  "ordinary renovation inspiration should remain publishable",
);
assert.equal(
  isSafeInspirationText("Oak & Beam Renovations"),
  true,
  "company names without contact information should remain publishable",
);
assert.equal(
  inspirationPublisherName("admin", null, "Brand"),
  "QuoteXbert Inspiration",
  "admin-curated posts should use the official editorial publisher name",
);
assert.equal(
  inspirationPublisherName(
    "contractor",
    "Concret Joe",
    "Joe",
    " EDITOR@QuoteXbert.com ",
  ),
  "QuoteXbert Inspiration",
  "configured administrator accounts should use the official publisher identity",
);
assert.equal(
  isOfficialInspirationPublisher("contractor", "publisher@quotexbert.com"),
  true,
);
assert.equal(
  isOfficialInspirationPublisher("contractor", "customer@example.ca"),
  false,
);
assert.equal(
  inspirationPublisherName("contractor", "Oak & Beam Renovations", "Sam"),
  "Oak & Beam Renovations",
  "contractor posts should retain their approved company identity",
);
assert.equal(
  isSafeInspirationText("The kitchen refresh. It feels bright and welcoming."),
  true,
  "ordinary punctuation should not be treated as an external website",
);
assert.equal(
  isApprovedAmazonCaUrl("https://www.amazon.ca/dp/B012345678"),
  true,
);
assert.equal(
  isApprovedAmazonCaUrl("http://www.amazon.ca/dp/B012345678"),
  false,
);
assert.equal(
  isApprovedAmazonCaUrl("https://amazon.ca.attacker.example/dp/B012345678"),
  false,
);
assert.equal(
  isApprovedAmazonCaUrl("https://user:pass@amazon.ca/dp/B012345678"),
  false,
);
assert.equal(
  isApprovedAmazonTrackingUrl(
    "https://www.amazon.ca/dp/B012345678?tag=sample-20",
  ),
  true,
);
assert.equal(
  isApprovedAmazonTrackingUrl("https://www.amazon.ca/dp/B012345678"),
  false,
);
assert.equal(
  isApprovedAmazonTrackingUrl(
    "https://amazon.ca.attacker.example/dp/B012345678?tag=sample-20",
  ),
  false,
);

assert.equal(
  getInspirationPostImageHref({
    contentType: "featured_product",
    relatedBlogSlug: "rainfall-shower-guide",
    slug: "bathroom-inspiration",
  }),
  "/blog/rainfall-shower-guide",
  "featured-product images should open the associated blog",
);
assert.equal(
  getInspirationPostImageHref({
    contentType: "homeowner",
    relatedBlogSlug: null,
    slug: "bathroom-inspiration",
  }),
  "/feed/bathroom-inspiration",
  "other inspiration images should open their feed detail page",
);

console.log("Inspiration safety checks passed.");
