import assert from "node:assert/strict";
import {
  buildAmazonCanadaProductLink,
  isValidAmazonCanadaTag,
} from "../lib/inspiration/amazon-associates";

assert.equal(isValidAmazonCanadaTag("example-20"), true);
assert.equal(isValidAmazonCanadaTag("bad tag&other=1"), false);
assert.equal(
  buildAmazonCanadaProductLink("https://www.amazon.ca/gp/product/B012345678?ref=example", "example-20"),
  "https://www.amazon.ca/dp/B012345678?tag=example-20",
);
assert.equal(buildAmazonCanadaProductLink("https://amazon.ca.attacker.test/dp/B012345678", "example-20"), null);
assert.equal(buildAmazonCanadaProductLink("https://www.amazon.ca/s?k=tools", "example-20"), null);
assert.equal(buildAmazonCanadaProductLink("https://www.amazon.ca/dp/B012345678", "bad&tag"), null);
console.log("Amazon Canada tracking link preparation tests passed");
