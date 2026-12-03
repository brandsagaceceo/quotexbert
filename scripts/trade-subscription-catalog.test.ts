import assert from "node:assert/strict";
import {
  getTradeSubscriptionPriceId,
  NEW_TRADE_SUBSCRIPTION_TRIAL_DAYS,
  parseTradeSubscriptionPriceCatalog,
} from "../lib/trade-subscription-catalog";

assert.equal(NEW_TRADE_SUBSCRIPTION_TRIAL_DAYS, 7);
assert.deepEqual(parseTradeSubscriptionPriceCatalog(undefined), {});
assert.equal(getTradeSubscriptionPriceId("Plumbing", ""), null);

const catalog = parseTradeSubscriptionPriceCatalog(
  JSON.stringify({
    Plumbing: "price_plumbing123",
    "painting-interior-exterior": "price_painting123",
  }),
);
assert.equal(catalog.Plumbing, "price_plumbing123");
assert.equal(catalog.Painting, "price_painting123");
assert.equal(
  getTradeSubscriptionPriceId(
    "general-plumbing",
    JSON.stringify({ Plumbing: "price_plumbing123" }),
  ),
  "price_plumbing123",
  "detailed categories resolve through the existing canonical category mapping",
);

assert.throws(
  () =>
    parseTradeSubscriptionPriceCatalog(
      JSON.stringify({ Unknown: "price_123" }),
    ),
  /Unknown contractor trade category/,
);
assert.throws(
  () => parseTradeSubscriptionPriceCatalog(JSON.stringify({ Plumbing: "25" })),
  /Invalid Stripe Price ID/,
);
assert.throws(
  () => parseTradeSubscriptionPriceCatalog("{"),
  /must contain valid JSON/,
);
assert.throws(
  () =>
    parseTradeSubscriptionPriceCatalog(
      JSON.stringify({
        Plumbing: "price_first123",
        "general-plumbing": "price_other123",
      }),
    ),
  /Conflicting Stripe Price IDs/,
);

console.log("trade-subscription-catalog tests passed");
