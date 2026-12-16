import assert from "node:assert/strict";
import {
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
  const envKeys = [
    "SEO_DRAFT_AUTOMATION_ENABLED",
    "SEO_DRAFT_BUDGET_APPROVED",
    "SEO_DRAFT_OPENAI_API_KEY",
    "OPENAI_API_KEY",
    "AI_GLOBAL_DAILY_REQUEST_LIMIT",
    "SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS",
    "SEO_DRAFT_CONTEXT_WINDOW_TOKENS",
    "SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION",
    "SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION",
  ] as const;
  const originalEnv = new Map(envKeys.map((key) => [key, process.env[key]]));
  try {
    for (const key of envKeys) delete process.env[key];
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

    process.env.AI_GLOBAL_DAILY_REQUEST_LIMIT = "100";
    process.env.SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS = "13877324";
    process.env.SEO_DRAFT_CONTEXT_WINDOW_TOKENS = "272000";
    process.env.SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION = "825000";
    process.env.SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION = "4950000";
    assert.equal(isSeoDraftAutomationEnabled(), true);

    process.env.SEO_DRAFT_CONTEXT_WINDOW_TOKENS = "271999";
    assert.equal(isSeoDraftAutomationEnabled(), false);
    process.env.SEO_DRAFT_CONTEXT_WINDOW_TOKENS = "272000";
    process.env.SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION = "824999";
    assert.equal(isSeoDraftAutomationEnabled(), false);
    process.env.SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION = "825000";

    delete process.env.AI_GLOBAL_DAILY_REQUEST_LIMIT;
    assert.equal(isSeoDraftAutomationEnabled(), false);
    delete process.env.SEO_DRAFT_AUTOMATION_ENABLED;
    assert.deepEqual(await generateNextSeoDraft(), { kind: "disabled" });
  } finally {
    for (const [key, value] of originalEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

verifyDraftSafety().then(() => {
  console.log("SEO content validation tests passed");
}).catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
