import assert from "node:assert/strict";
import { downloadPortfolioImage } from "@/lib/inspiration/media";

async function main() {
  const originalFetch = globalThis.fetch;
  let fetched = 0;
  try {
    globalThis.fetch = async (_url, init) => {
      fetched++;
      assert.equal(init?.redirect, "error");
      return new Response(new Uint8Array([1, 2, 3]), {
        headers: { "content-type": "image/webp" },
      });
    };
    await assert.rejects(() => downloadPortfolioImage("https://example.com/image"));
    await assert.rejects(() => downloadPortfolioImage("https://example.public.blob.vercel-storage.com:8443/image"));
    assert.equal(fetched, 0);
    const bytes = await downloadPortfolioImage("https://example.public.blob.vercel-storage.com/image.webp");
    assert.deepEqual([...bytes], [1, 2, 3]);
    globalThis.fetch = async () => new Response(new Uint8Array(4 * 1024 * 1024 + 1), {
      headers: { "content-type": "image/webp" },
    });
    await assert.rejects(() => downloadPortfolioImage("https://example.public.blob.vercel-storage.com/image.webp"), /IMAGE_SIZE_INVALID/);
    console.log("Inspiration private portfolio snapshot tests passed");
  } finally {
    globalThis.fetch = originalFetch;
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
