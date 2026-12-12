import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";

async function main() {
  const marker = process.env.QX_LAUNCH_TEST_MARKER ?? "";
  assert.match(marker, /^[0-9a-f]{32}$/);
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55439");
  assert.equal(url.username, "qx_local_test");
  assert.equal(url.pathname, `/qx_launch_${marker}`);
  const guard = await prisma.$queryRaw<Array<{ identity: string; database: string }>>`
    SELECT identity, current_database() AS database FROM qx_launch_guard.identity
  `;
  assert.deepEqual(guard, [{ identity: marker, database: `qx_launch_${marker}` }]);

  const [quote] = await prisma.quote.findMany({
    where: { id: "launch-quote" },
    include: { items: true, conversation: true, job: true },
  });
  assert.ok(quote);
  assert.equal(quote.totalCost, 120);
  assert.equal(quote.aiTaskApprovalId, null);
  const project = await prisma.savedProject.findUniqueOrThrow({ where: { id: "launch-project" } });
  assert.equal(project.homeownerId, "launch-homeowner");
  assert.equal(project.privateCustomerId, null);
  assert.equal(project.contractorQuotedValueCents, null);
  const newQuote = await prisma.quote.create({
    data: {
      conversationId: "launch-conversation", jobId: "launch-job", contractorId: "launch-contractor",
      title: "New quote", description: "Fictional", scope: "Paint", totalCost: 150,
    },
  });
  assert.equal((await prisma.quote.update({ where: { id: newQuote.id }, data: { status: "sent" } })).status, "sent");
  const newProject = await prisma.savedProject.create({
    data: { homeownerId: "launch-homeowner", title: "New project", description: "Fictional", category: "painting" },
  });
  assert.equal((await prisma.savedProject.update({ where: { id: newProject.id }, data: { title: "Updated" } })).title, "Updated");
  await assert.rejects(prisma.quote.update({
    where: { id: quote.id },
    data: { aiTaskApprovalId: "disabled" },
  }), /quotes_launch_ai_approval_disabled_check/);
  await assert.rejects(prisma.savedProject.update({
    where: { id: project.id },
    data: { contractorQuotedValueCents: 100 },
  }), /saved_projects_launch_private_fields_disabled_check/);
  await assert.rejects(prisma.savedProject.update({
    where: { id: project.id },
    data: { privateCustomerId: "disabled" },
  }), /saved_projects_launch_private_fields_disabled_check/);

  const sql = readFileSync("docs/proposals/launch-inspiration-feed.sql", "utf8");
  const tables = [...sql.matchAll(/CREATE TABLE "([^"]+)"/g)].map((match) => match[1]);
  assert.equal(tables.length, 12);
  const columns = await prisma.$queryRaw<Array<{ table_name: string; column_name: string }>>`
    SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'
  `;
  for (const table of tables) {
    const model = Prisma.dmmf.datamodel.models.find((item) => item.dbName === table);
    assert.ok(model, `Missing Prisma model for ${table}`);
    const actual = columns.filter((column) => column.table_name === table).map((column) => column.column_name).sort();
    const expected = model.fields.filter((field) => field.kind === "scalar" || field.kind === "enum")
      .map((field) => field.dbName ?? field.name).sort();
    assert.deepEqual(actual, expected, `Unexpected columns for ${table}`);
  }
  const indexes = [...sql.matchAll(/CREATE (?:UNIQUE )?INDEX "([^"]+)"/g)].map((match) => match[1]);
  const constraints = [...sql.matchAll(/ADD CONSTRAINT "([^"]+)" FOREIGN KEY/g)].map((match) => match[1]);
  const actualIndexes = await prisma.$queryRaw<Array<{ indexname: string }>>`
    SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
  `;
  const actualConstraints = await prisma.$queryRaw<Array<{ conname: string }>>`
    SELECT c.conname FROM pg_constraint c
    JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public'
  `;
  for (const name of indexes) assert.ok(actualIndexes.some((item) => item.indexname === name), `Missing index ${name}`);
  for (const name of constraints) assert.ok(actualConstraints.some((item) => item.conname === name), `Missing foreign key ${name}`);

  const post = await prisma.inspirationPost.create({
    data: {
      id: "launch-post", slug: "launch-post", authorId: "launch-homeowner",
      title: "Fictional inspiration", caption: "Paint", category: "painting",
      imageAlt: "Room", imageRightsSource: "owned",
    },
  });
  await prisma.inspirationComment.create({ data: { postId: post.id, authorId: "launch-homeowner", body: "Nice" } });
  await prisma.inspirationPostLike.create({ data: { postId: post.id, userId: "launch-contractor" } });
  await prisma.inspirationPostSave.create({ data: { postId: post.id, userId: "launch-contractor" } });
  await prisma.inspirationFollow.create({ data: { followerId: "launch-contractor", creatorId: "launch-homeowner" } });
  await prisma.inspirationBlock.create({ data: { blockerId: "launch-homeowner", blockedId: "launch-contractor" } });
  await prisma.inspirationReport.create({ data: { postId: post.id, reporterId: "launch-contractor", reason: "review" } });
  await prisma.inspirationModerationEvent.create({ data: { postId: post.id, moderatorId: "launch-contractor", action: "approve" } });
  const product = await prisma.affiliateProduct.create({
    data: {
      id: "launch-product", productIdentifier: "fictional-product", name: "Fictional",
      category: "painting", destinationUrl: "https://example.invalid", trackingUrl: "https://example.invalid",
      description: "Fictional",
    },
  });
  await prisma.inspirationPostProduct.create({ data: { postId: post.id, productId: product.id } });
  const article = await prisma.seoArticle.create({
    data: {
      id: "launch-article", topicId: "painting", title: "Fictional", slug: "launch-article",
      excerpt: "Fictional", content: "Fictional", category: "painting", seoTitle: "Fictional",
      seoDescription: "Fictional", canonicalUrl: "https://example.invalid/article",
    },
  });
  await prisma.affiliateProductArticle.create({ data: { productId: product.id, articleId: article.id } });
  await prisma.inspirationContentBundle.create({
    data: { idempotencyKey: "launch-bundle", postId: post.id, productId: product.id, articleId: article.id },
  });
  const result = await prisma.inspirationContentBundle.updateMany({
    where: { postId: post.id }, data: { status: "published" },
  });
  assert.equal(result.count, 1);
  await assert.rejects(prisma.inspirationPost.create({
    data: {
      slug: "invalid-author", authorId: "missing-user", title: "Invalid",
      caption: "Invalid", category: "painting", imageAlt: "Invalid", imageRightsSource: "owned",
    },
  }), /inspiration_posts_authorId_fkey/);
  console.log("Launch migration proposals passed isolated PostgreSQL checks.");
}

main().finally(() => prisma.$disconnect());
