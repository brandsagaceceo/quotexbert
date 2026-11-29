import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { NextFetchEvent } from "next/dist/server/web/spec-extension/fetch-event";

test("middleware rejects an unsafe Preview request before invoking Clerk", async () => {
  const previous = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV = "preview";
  try {
    const { default: middleware } = await import("../middleware");
    const request = new NextRequest("https://preview.example.com/api/webhooks/clerk", { method: "POST" });
    const event = new NextFetchEvent({ request, page: "/middleware", context: undefined });
    const response = await middleware(request, event);
    assert.ok(response);
    assert.equal(response.status, 503);
  } finally {
    if (previous === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previous;
  }
});

test("Preview role emails do not call the configured email provider", async () => {
  const originalEnv = process.env.VERCEL_ENV;
  const originalKey = process.env.RESEND_API_KEY;
  const originalFetch = globalThis.fetch;
  let requests = 0;
  process.env.VERCEL_ENV = "preview";
  process.env.RESEND_API_KEY = "re_test_nonproduction";
  globalThis.fetch = async () => {
    requests++;
    return new Response("{}", { status: 200 });
  };
  try {
    const { sendWelcomeEmail } = await import("../lib/email");
    const result = await sendWelcomeEmail({ id: "test", email: "test@example.com", role: "homeowner" });
    assert.equal(result.success, false);
    assert.equal(requests, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalEnv;
    if (originalKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalKey;
  }
});
