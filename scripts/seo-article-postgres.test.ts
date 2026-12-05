import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "../lib/prisma";
import { assertIsolatedTestDatabase } from "./local-postgres-guard";

const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
const adminModulePath = require.resolve("@/lib/seo/admin-auth");
const adminModule = new moduleConstructor(adminModulePath);
let authorized = false;
adminModule.filename = adminModulePath;
adminModule.loaded = true;
adminModule.exports = { resolveSeoAdmin: async () => authorized ? { id: "fictional-admin" } : null };
require.cache[adminModulePath] = adminModule;

const action = require("../app/api/admin/seo-articles/[id]/action/route") as typeof import("../app/api/admin/seo-articles/[id]/action/route");
const sitemap = (require("../app/sitemap") as typeof import("../app/sitemap")).default;

async function main() {
  await assertIsolatedTestDatabase();
  const suffix = randomUUID();
  const id = `test-seo-${suffix}`;
  const slot = `test-slot-${suffix}`;
  const slug = `test-blog-${suffix}`;
  const baseUrl = "https://example.invalid";
  process.env.NEXT_PUBLIC_URL = baseUrl;
  const data = {
    id, slotKey: slot, slug, topicId: `fictional-${suffix}`,
    title: "Fictional test article", excerpt: "Fictional test excerpt.",
    content: "Fictional test content.", category: "test",
    seoTitle: "Fictional SEO title", seoDescription: "Fictional SEO description.",
    canonicalUrl: `${baseUrl}/blog/${slug}`, status: "draft",
  };
  const runAction = (name: string) => action.POST(
    new NextRequest("http://localhost/api/admin/seo-articles/test/action", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: name }),
    }),
    { params: { id } },
  );
  try {
    await prisma.seoArticle.create({ data });
    await assert.rejects(
      prisma.seoArticle.create({ data: { ...data, id: `${id}-duplicate`, slug: `${slug}-duplicate` } }),
      (error: unknown) => typeof error === "object" && error !== null && "code" in error && error.code === "P2002",
    );
    assert.equal((await runAction("approve")).status, 403);
    authorized = true;
    assert.equal((await runAction("publish")).status, 409);
    assert.equal((await sitemap()).some((entry) => entry.url === data.canonicalUrl), false);
    assert.equal((await runAction("approve")).status, 200);
    delete process.env.VERCEL_ENV;
    assert.equal((await runAction("publish")).status, 403);
    process.env.VERCEL_ENV = "production";
    assert.equal((await runAction("publish")).status, 200);
    const stored = await prisma.seoArticle.findUniqueOrThrow({ where: { id } });
    assert.equal(stored.status, "published");
    assert.equal(stored.seoTitle, data.seoTitle);
    assert.equal(stored.seoDescription, data.seoDescription);
    assert.ok(stored.approvedAt);
    assert.ok(stored.publishedAt);
    assert.equal((await sitemap()).some((entry) => entry.url === data.canonicalUrl), true);
    console.log("Isolated PostgreSQL Blog deduplication, approval and sitemap tests passed");
  } finally {
    await prisma.seoArticle.deleteMany({ where: { id: { in: [id, `${id}-duplicate`] } } });
  }
}

main()
  .catch((error: unknown) => { console.error(error); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
