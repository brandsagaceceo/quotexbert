import assert from "node:assert/strict";
import {
  findContactContentIssue,
  isApprovedAmazonCaUrl,
  isSafeInspirationText,
} from "@/lib/inspiration/safety";
import { getInspirationPostImageHref } from "@/lib/inspiration/links";

const unsafeTextCases = [
  ["email address", "Write to renovator@example.ca for details.", "email"],
  ["phone number", "Call 416-555-2182 today.", "phone"],
  ["street address", "Visit 12 Oak Street for a tour.", "address"],
  ["disguised link", "See my page at example [dot] com.", "link"],
  [
    "off-platform request",
    "DM me on Instagram for a quote.",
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
