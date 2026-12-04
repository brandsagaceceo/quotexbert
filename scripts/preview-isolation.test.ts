import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import test from "node:test";
import {
  allowPreviewRequest,
  isAllowedPreviewUploadType,
  isRestrictedEnvironment,
} from "../lib/preview-isolation";

if (!globalThis.crypto) {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto });
}

const preview = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: "integration/release-1-homepage-security-preview",
  QUOTEXBERT_PREVIEW_ISOLATED: "true",
  DATABASE_URL: "postgresql://test:test@ep-polished-sky-bc3sq2xz-pooler.c-16.us-east-1.aws.neon.tech/neondb?sslmode=require",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from("sure-horse-2.clerk.accounts.dev$").toString("base64")}`,
  CLERK_SECRET_KEY: "sk_test_abcdefghijklmnop",
};

test("Preview fails closed without verified isolated database and development Clerk keys", async () => {
  const invalid = [
    { ...preview, QUOTEXBERT_PREVIEW_ISOLATED: undefined },
    { ...preview, VERCEL_GIT_COMMIT_REF: "another-branch" },
    { ...preview, DATABASE_URL: undefined },
    { ...preview, DATABASE_URL: "not-a-url" },
    { ...preview, DATABASE_URL: preview.DATABASE_URL.replace(".c-16.us-east-1", ".example.com") },
    { ...preview, DATABASE_URL: preview.DATABASE_URL.replace(".c-16.us-east-1", ".c-17.us-east-1") },
    { ...preview, DATABASE_URL: preview.DATABASE_URL + "&host=production.example.com" },
    { ...preview, DATABASE_URL: preview.DATABASE_URL + "&sslmode=disable" },
    { ...preview, DATABASE_URL: preview.DATABASE_URL.replace("sslmode=require", "sslmode=disable") },
    { ...preview, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_abcdefghijklmnop" },
    { ...preview, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_abcdefghijklmnop" },
    { ...preview, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from("other.clerk.accounts.dev$").toString("base64")}` },
    { ...preview, CLERK_SECRET_KEY: "sk_live_abcdefghijklmnop" },
  ];
  for (const env of invalid) {
    assert.equal(await allowPreviewRequest(env, "/api/user/role", "POST"), false);
  }
  assert.equal(await allowPreviewRequest({ NODE_ENV: "production" }, "/", "GET"), false);
});

test("isolated Preview allows only the intended test journey", async () => {
  for (const [path, method] of [
    ["/", "GET"], ["/sign-in", "GET"], ["/onboarding", "GET"],
    ["/branding/quotexbert-qx-icon-display.webp", "GET"],
    ["/branding/quotexbert-wordmark-display.webp", "GET"],
    ["/api/jobs", "GET"], ["/api/jobs", "HEAD"],
    ["/api/notifications", "GET"], ["/api/notifications", "HEAD"],
    ["/api/threads", "GET"], ["/api/threads", "HEAD"],
    ["/api/threads/thread-123/messages", "GET"],
    ["/api/contractors/profile", "GET"],
    ["/api/user/role", "POST"],
    ["/api/ai-estimates/save", "POST"],
    ["/api/upload", "POST"], ["/api/private-photo", "GET"],
    ["/api/private-photo", "HEAD"],
  ] as const) {
    assert.equal(await allowPreviewRequest(preview, path, method), true, `${method} ${path}`);
  }
  for (const [path, method] of [
    ["/api/webhooks/clerk", "POST"], ["/api/stripe/webhook", "POST"],
    ["/api/upload", "GET"], ["/api/upload", "DELETE"],
    ["/api/private-photo", "POST"], ["/api/admin/comp", "POST"],
    ["/api/cron/seo-drafts", "GET"], ["/api/transcribe", "POST"],
    ["/api/user/role", "GET"], ["/api/jobs", "POST"],
    ["/api/notifications", "PATCH"], ["/api/threads", "POST"],
    ["/api/threads/thread-123/messages", "POST"],
    ["/api/threads/thread-123/messages", "PATCH"],
    ["/api/contractors/profile", "PUT"],
    ["/api/contractors/metrics", "GET"],
    ["/api/threads/thread-123", "GET"],
    ["/api/not-allowlisted", "GET"],
    ["/api/estimate", "POST"], ["/api/auth/anything", "POST"],
    ["/profile", "POST"], ["/api/user/role/anything", "POST"],
    ["/branding/quotexbert-wordmark-display.webp", "POST"],
    ["/api/user/role", "DELETE"],
  ] as const) {
    assert.equal(await allowPreviewRequest(preview, path, method), false, `${method} ${path}`);
  }
});

test("restricted environments allow only private homeowner photo uploads", () => {
  assert.equal(isAllowedPreviewUploadType(preview, "leads"), true);
  for (const uploadType of ["profile", "logo", "portfolio"]) {
    assert.equal(isAllowedPreviewUploadType(preview, uploadType), false);
  }
  for (const env of [
    { VERCEL_ENV: "production" },
    { VERCEL_ENV: "development" },
  ]) {
    assert.equal(isAllowedPreviewUploadType(env, "profile"), true);
  }
});

test("AI estimate requires an explicitly verified budget and pinned project key", async () => {
  const key = "sk-proj-test-key";
  const fingerprint = createHash("sha256").update(key).digest("hex");
  const approved = {
    ...preview,
    OPENAI_API_KEY: key,
    PREVIEW_AI_BUDGET_VERIFIED: "true",
    PREVIEW_OPENAI_KEY_SHA256: fingerprint,
    OPENAI_PROJECT_ID: "proj_test123",
    PREVIEW_OPENAI_PROJECT_ID: "proj_test123",
  };
  assert.equal(await allowPreviewRequest(approved, "/api/estimate", "POST"), true);
  assert.equal(await allowPreviewRequest({ ...approved, PREVIEW_AI_BUDGET_VERIFIED: "TRUE" }, "/api/estimate", "POST"), false);
  assert.equal(await allowPreviewRequest({ ...approved, PREVIEW_OPENAI_KEY_SHA256: "0".repeat(64) }, "/api/estimate", "POST"), false);
  assert.equal(await allowPreviewRequest({ ...approved, OPENAI_API_KEY: "sk-live-test" }, "/api/estimate", "POST"), false);
  assert.equal(await allowPreviewRequest({ ...approved, OPENAI_PROJECT_ID: "proj_other" }, "/api/estimate", "POST"), false);
  assert.equal(await allowPreviewRequest({ ...approved, OPENAI_BASE_URL: "https://other.example.com/v1" }, "/api/estimate", "POST"), false);
});

test("Production and local development retain existing behavior", async () => {
  for (const env of [{ VERCEL_ENV: "production" }, { NODE_ENV: "development" }, { VERCEL_ENV: "development" }]) {
    assert.equal(isRestrictedEnvironment(env), false);
    assert.equal(await allowPreviewRequest(env, "/api/admin/comp", "POST"), true);
    for (const path of [
      "/api/jobs",
      "/api/notifications",
      "/api/threads",
      "/api/contractors/profile",
    ]) {
      assert.equal(await allowPreviewRequest(env, path, "GET"), true);
    }
  }
  assert.equal(isRestrictedEnvironment({ VERCEL: "1" }), true);
  assert.equal(isRestrictedEnvironment({ VERCEL_ENV: "unknown" }), true);
});
