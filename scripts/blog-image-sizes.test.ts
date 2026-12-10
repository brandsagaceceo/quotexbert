import assert from "node:assert/strict";
import { optimizeStaticBlogImages, unsplashSourceSet } from "../lib/blog-image-sizes";

const source = "https://images.unsplash.com/photo-123-abc?w=1200&h=600&fit=crop";
const srcset = unsplashSourceSet(source);
assert.ok(srcset);
assert.match(srcset, /w=480&h=240&fit=crop 480w/);
assert.match(srcset, /w=960&h=480&fit=crop 960w/);
assert.match(srcset, /w=1200&h=600&fit=crop 1200w/);
assert.equal(unsplashSourceSet("https://images.unsplash.com.attacker.test/photo-123?w=1200&h=600"), null);
assert.equal(unsplashSourceSet("https://images.unsplash.com/photo-123?w=1200"), null);
const original = `<p>Text</p><img src="${source}" alt="Kitchen" class="w-full" />`;
const transformed = optimizeStaticBlogImages(original);
assert.match(transformed, /srcset="[^"]+ 480w, [^"]+ 960w, [^"]+ 1200w"/);
assert.match(transformed, /loading="lazy"/);
assert.match(transformed, /alt="Kitchen"/);
assert.equal(optimizeStaticBlogImages(transformed), transformed);
assert.equal(optimizeStaticBlogImages('<img src="https://example.com/image.jpg" alt="Other" />'), '<img src="https://example.com/image.jpg" alt="Other" />');
console.log("Blog image responsive size tests passed");
