import assert from "node:assert/strict";
import {
  hasDuplicateSeoArticleContent,
  parseGeneratedSeoArticle,
  parseSeoArticleEdits,
} from "../lib/seo/article-validation";
import {
  generateNextSeoDraft,
  getNextPublicationSlot,
  isSeoDraftAutomationEnabled,
} from "../lib/seo/article-generation";
import { APPROVED_SEO_TOPICS } from "../lib/seo/topics";
import { getSeoDraftingClient } from "../lib/openai-client";
import { AFFILIATE_DISCLOSURE } from "../lib/seo/affiliate-products";
import { AMAZON_ASSOCIATE_DISCLOSURE } from "../lib/inspiration/constants";

const topic = APPROVED_SEO_TOPICS[0];
assert.ok(topic);

const sections = Array.from({ length: 5 }, (_, section) => {
  const words = Array.from(
    { length: 145 },
    (_, word) => `advice${section}item${word}`,
  ).join(" ");
  return `## Planning step ${section + 1}\n\n${words}`;
});
const content = [
  "A practical Ontario renovation guide for homeowners.",
  ...sections,
  `Use the [QuoteXbert calculator](${topic.internalLinks[0]}) to organize project details.`,
].join("\n\n");
const validArticle = {
  title: "A Practical Ontario Home Renovation Planning Guide",
  excerpt:
    "Learn how to plan a renovation scope, compare local quotes, choose materials, and prepare useful questions before work begins.",
  content,
  seoTitle: "Ontario Renovation Planning: A Practical Homeowner Guide",
  seoDescription:
    "Plan an Ontario renovation with practical advice on scope, local quotes, material choices, timelines, and questions for qualified contractors.",
  tags: ["Ontario renovation", "homeowner planning"],
  sourceNotes: [],
  affiliateProductIds: [],
};

assert.ok(parseGeneratedSeoArticle(validArticle, topic));
assert.equal(AFFILIATE_DISCLOSURE, AMAZON_ASSOCIATE_DISCLOSURE);
assert.equal(
  hasDuplicateSeoArticleContent(
    content.replace(/\r?\n/g, "\r\n").replace(
      `(${topic.internalLinks[0]})`,
      "(/a-different-approved-url)",
    ),
    [content],
  ),
  true,
);
assert.equal(
  hasDuplicateSeoArticleContent(`${content}\n\nAn additional original section.`, [
    content,
  ]),
  false,
);
assert.equal(hasDuplicateSeoArticleContent("Short draft", ["Short draft"]), false);
assert.equal(
  parseGeneratedSeoArticle(
    {
      ...validArticle,
      content: `${content}\n\n[External source](https://example.com)`,
    },
    topic,
  ),
  null,
);
assert.equal(
  parseGeneratedSeoArticle(
    { ...validArticle, affiliateProductIds: ["unapproved-product"] },
    topic,
  ),
  null,
);
assert.ok(parseSeoArticleEdits({ ...validArticle, content }, topic));
const approvedImage =
  "https://store.public.blob.vercel-storage.com/seo-content/admin/image.webp";
assert.ok(
  parseSeoArticleEdits(
    { ...validArticle, content: `${content}\n\n![Kitchen](${approvedImage})` },
    topic,
  ),
);
assert.equal(
  parseSeoArticleEdits(
    { ...validArticle, content: `${content}\n\n![Kitchen](https://example.com/image.jpg)` },
    topic,
  ),
  null,
);
assert.equal(
  parseSeoArticleEdits(
    { ...validArticle, content: `${content}\n\n[External](${approvedImage})` },
    topic,
  ),
  null,
);
assert.equal(
  parseSeoArticleEdits(
    {
      ...validArticle,
      content: `${content}\n\n[External](https://example.com)`,
    },
    topic,
  ),
  null,
);

const mondayBeforeSlot = getNextPublicationSlot(
  new Date("2026-03-02T13:00:00.000Z"),
);
assert.equal(mondayBeforeSlot.toISOString(), "2026-03-02T14:00:00.000Z");
const mondayAfterSlot = getNextPublicationSlot(
  new Date("2026-03-02T15:00:00.000Z"),
);
assert.equal(mondayAfterSlot.toISOString(), "2026-03-04T14:00:00.000Z");

async function verifyDraftSafety() {
  const variables = [
    "SEO_DRAFT_AUTOMATION_ENABLED",
    "SEO_DRAFT_BUDGET_APPROVED",
    "SEO_DRAFT_AUTOMATION_LIVE_APPROVED",
    "SEO_DRAFT_AUTOMATION_PREVIEW_ENABLED",
    "SEO_PUBLISHING_SCHEMA_READY",
    "QUOTEXBERT_PREVIEW_ISOLATED",
    "AI_GLOBAL_DAILY_REQUEST_LIMIT",
    "SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS",
    "SEO_DRAFT_CONTEXT_WINDOW_TOKENS",
    "SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION",
    "SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION",
    "VERCEL_ENV",
    "OPENAI_API_KEY",
    "SEO_DRAFT_OPENAI_API_KEY",
  ] as const;
  const originals = new Map(variables.map((name) => [name, process.env[name]]));
  try {
    for (const name of variables) delete process.env[name];
    process.env.OPENAI_API_KEY = "test-shared-key";
    assert.equal(isSeoDraftAutomationEnabled(), false);
    process.env.SEO_DRAFT_AUTOMATION_ENABLED = "true";
    process.env.SEO_DRAFT_BUDGET_APPROVED = "true";
    assert.equal(getSeoDraftingClient(), null);
    process.env.SEO_DRAFT_OPENAI_API_KEY = "test-shared-key";
    assert.equal(getSeoDraftingClient(), null);
    process.env.SEO_DRAFT_OPENAI_API_KEY = "test-dedicated-key";
    assert.ok(getSeoDraftingClient());
    assert.equal(isSeoDraftAutomationEnabled(), false);
    assert.deepEqual(await generateNextSeoDraft(), { kind: "disabled" });

    process.env.SEO_DRAFT_BUDGET_APPROVED = "true";
    process.env.SEO_PUBLISHING_SCHEMA_READY = "true";
    process.env.AI_GLOBAL_DAILY_REQUEST_LIMIT = "10";
    process.env.SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS = "1000000";
    process.env.SEO_DRAFT_CONTEXT_WINDOW_TOKENS = "100000";
    process.env.SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION = "1000000";
    process.env.SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION = "1000000";
    process.env.VERCEL_ENV = "preview";
    process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
    process.env.SEO_DRAFT_AUTOMATION_PREVIEW_ENABLED = "true";
    assert.equal(isSeoDraftAutomationEnabled(), true);
    delete process.env.SEO_PUBLISHING_SCHEMA_READY;
    assert.equal(isSeoDraftAutomationEnabled(), false);
    process.env.SEO_PUBLISHING_SCHEMA_READY = "true";
    process.env.VERCEL_ENV = "production";
    assert.equal(isSeoDraftAutomationEnabled(), false);
    process.env.SEO_DRAFT_AUTOMATION_LIVE_APPROVED = "true";
    assert.equal(isSeoDraftAutomationEnabled(), true);
  } finally {
    for (const [name, value] of originals) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

verifyDraftSafety().then(() => {
  console.log("SEO content validation tests passed");
}).catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
