import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "../lib/prisma";
import { assertIsolatedTestDatabase } from "./local-postgres-guard";

const moduleConstructor = require("node:module").Module as new (
  id: string,
) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

const suffix = randomUUID();
const homeowner = `test-homeowner-${suffix}`;
const contractor = `test-contractor-${suffix}`;
const admin = `test-admin-${suffix}`;
let actor = homeowner;
let adminAuthorized = false;
mock("@/lib/server-auth", {
  resolveAuthUser: async () => ({ user: { dbUserId: actor } }),
});
mock("@/lib/seo/admin-auth", {
  resolveSeoAdmin: async () => (adminAuthorized ? { id: admin } : null),
});
mock("@clerk/nextjs/server", {
  auth: async () => ({ userId: null }),
});
mock("@/lib/inspiration/media", {
  uploadInspirationImage: async () =>
    `inspiration-submissions/${homeowner}/fictional.webp`,
  deleteInspirationImage: async () => {},
});

const posts =
  require("../app/api/inspiration/posts/route") as typeof import("../app/api/inspiration/posts/route");
const actions =
  require("../app/api/inspiration/posts/[slug]/actions/route") as typeof import("../app/api/inspiration/posts/[slug]/actions/route");
const comments =
  require("../app/api/inspiration/posts/[slug]/comments/route") as typeof import("../app/api/inspiration/posts/[slug]/comments/route");
const moderation =
  require("../app/api/admin/inspiration/posts/[id]/route") as typeof import("../app/api/admin/inspiration/posts/[id]/route");
const image =
  require("../app/api/inspiration/posts/[slug]/image/route") as typeof import("../app/api/inspiration/posts/[slug]/image/route");

function jsonRequest(path: string, method: string, body: object) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function main() {
  await assertIsolatedTestDatabase();
  process.env.INSPIRATION_FEED_ENABLED = "true";
  process.env.INSPIRATION_DATABASE_READY = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.INSPIRATION_PREVIEW_WRITES_ENABLED = "true";
  delete process.env.VERCEL_ENV;
  const ids = [homeowner, contractor, admin];
  try {
    await prisma.user.createMany({
      data: [
        {
          id: homeowner,
          email: `${homeowner}@example.invalid`,
          role: "homeowner",
          displayName: "Fictional homeowner",
        },
        {
          id: contractor,
          email: `${contractor}@example.invalid`,
          role: "contractor",
          displayName: "Fictional contractor",
        },
        { id: admin, email: `${admin}@example.invalid`, role: "admin" },
      ],
    });
    await prisma.contractorProfile.create({
      data: {
        userId: contractor,
        companyName: "Fictional contractor",
        trade: "General",
      },
    });
    const form = new FormData();
    for (const [key, value] of Object.entries({
      title: "Fictional shelf inspiration",
      caption: "A simple shelf idea.",
      imageAlt: "A fictional shelf",
      category: "diy",
      contentType: "diy",
      ownershipConfirmed: "true",
      publicationPermissionConfirmed: "true",
    }))
      form.set(key, value);
    form.set(
      "file",
      new File([new Uint8Array([1])], "fictional.webp", { type: "image/webp" }),
    );
    const submitted = await posts.POST(
      new NextRequest("http://localhost/api/inspiration/posts", {
        method: "POST",
        body: form,
      }),
    );
    assert.equal(submitted.status, 201);
    const { post } = (await submitted.json()) as {
      post: { id: string; slug: string; status: string };
    };
    assert.equal(post.status, "pending");
    const moderate = (body: object) =>
      moderation.PATCH(
        jsonRequest(`/api/admin/inspiration/posts/${post.id}`, "PATCH", body),
        { params: { id: post.id } },
      );
    assert.equal((await moderate({ action: "approve" })).status, 403);
    adminAuthorized = true;
    assert.equal((await moderate({ action: "approve" })).status, 400);
    assert.equal(
      (
        await moderate({
          action: "approve",
          imageReview: {
            contactDetailsReviewed: true,
            qrCodesReviewed: true,
            privateInformationReviewed: true,
            imageRightsReviewed: true,
          },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await moderate({
          action: "approve",
          imageReview: {
            contactDetailsReviewed: true,
            qrCodesReviewed: true,
            businessAdvertisementsReviewed: true,
            privateInformationReviewed: true,
            imageRightsReviewed: true,
          },
        })
      ).status,
      200,
    );
    const legacy = await prisma.inspirationPost.create({
      data: {
        slug: `legacy-${suffix}`,
        authorId: homeowner,
        title: "Old photo",
        caption: "Old photo",
        category: "diy",
        imageAlt: "Shelves",
        imagePath: `inspiration-submissions/${homeowner}/legacy.webp`,
        imageRightsSource: "user_upload",
        status: "published",
        publishedAt: new Date(),
      },
    });
    const unreviewedImage = await image.GET(
      new NextRequest(
        `http://localhost/api/inspiration/posts/${legacy.slug}/image`,
      ),
      { params: { slug: legacy.slug } },
    );
    assert.equal(unreviewedImage.status, 404);
    const initialList = await posts.GET(
      new NextRequest("http://localhost/api/inspiration/posts"),
    );
    const initialPayload = (await initialList.json()) as {
      posts: Array<{ id: string }>;
    };
    assert.equal(
      initialPayload.posts.some((item) => item.id === legacy.id),
      false,
    );
    const urlOnly = await prisma.inspirationPost.create({
      data: {
        slug: `url-only-${suffix}`,
        authorId: homeowner,
        title: "Old photo",
        caption: "Old photo",
        category: "diy",
        imageAlt: "Shelves",
        imageUrl: "https://example.public.blob.vercel-storage.com/old.webp",
        imageRightsSource: "contractor_portfolio",
        status: "pending",
        ownershipConfirmedAt: new Date(),
        publicationPermissionAt: new Date(),
      },
    });
    const review = {
      contactDetailsReviewed: true,
      qrCodesReviewed: true,
      businessAdvertisementsReviewed: true,
      privateInformationReviewed: true,
      imageRightsReviewed: true,
    };
    const urlApproval = await moderation.PATCH(
      jsonRequest(`/api/admin/inspiration/posts/${urlOnly.id}`, "PATCH", {
        action: "approve",
        imageReview: review,
      }),
      { params: { id: urlOnly.id } },
    );
    assert.equal(urlApproval.status, 409);
    await prisma.inspirationPost.update({
      where: { id: post.id },
      data: { imageAlt: "person@example.invalid." },
    });
    assert.equal(
      (await moderate({ action: "restore", imageReview: review })).status,
      400,
    );
    await prisma.inspirationPost.update({
      where: { id: post.id },
      data: { imageAlt: "A fictional shelf" },
    });
    await prisma.inspirationPost.update({
      where: { id: post.id },
      data: { aiGenerated: true },
    });
    actor = contractor;
    const path = `/api/inspiration/posts/${post.slug}`;
    const act = (body: object) =>
      actions.POST(jsonRequest(`${path}/actions`, "POST", body), {
        params: { slug: post.slug },
      });
    assert.equal((await act({ action: "like", active: true })).status, 200);
    assert.equal((await act({ action: "like", active: true })).status, 200);
    assert.equal(
      await prisma.inspirationPostLike.count({ where: { postId: post.id } }),
      1,
    );
    assert.equal((await act({ action: "save", active: true })).status, 200);
    assert.equal(
      await prisma.inspirationPostSave.count({
        where: { postId: post.id, userId: contractor },
      }),
      1,
    );
    assert.equal(
      (
        await comments.POST(
          jsonRequest(`${path}/comments`, "POST", { body: "A useful idea." }),
          { params: { slug: post.slug } },
        )
      ).status,
      403,
    );
    assert.equal(
      await prisma.inspirationComment.count({ where: { postId: post.id } }),
      0,
    );
    await prisma.user.update({
      where: { id: contractor },
      data: { role: "homeowner" },
    });
    assert.equal(
      (
        await comments.POST(
          jsonRequest(`${path}/comments`, "POST", { body: "Switched role." }),
          { params: { slug: post.slug } },
        )
      ).status,
      403,
    );
    await prisma.user.update({
      where: { id: contractor },
      data: { role: "contractor" },
    });
    actor = homeowner;
    assert.equal(
      (
        await comments.POST(
          jsonRequest(`${path}/comments`, "POST", { body: "A useful idea." }),
          { params: { slug: post.slug } },
        )
      ).status,
      201,
    );
    assert.equal(
      (
        await comments.POST(
          jsonRequest(`${path}/comments`, "POST", {
            body: "Email me at person@example.invalid",
          }),
          { params: { slug: post.slug } },
        )
      ).status,
      400,
    );
    const concurrentComments = await Promise.all(
      Array.from({ length: 7 }, () =>
        comments.POST(
          jsonRequest(`${path}/comments`, "POST", {
            body: "Another useful idea.",
          }),
          { params: { slug: post.slug } },
        ),
      ),
    );
    assert.equal(
      concurrentComments.filter((response) => response.status === 201).length,
      4,
    );
    assert.equal(
      concurrentComments.filter((response) => response.status === 429).length,
      3,
    );
    actor = contractor;
    assert.equal(
      (await act({ action: "report", reason: "privacy" })).status,
      201,
    );
    assert.equal(
      (await act({ action: "report", reason: "privacy" })).status,
      409,
    );
    const list = await posts.GET(
      new NextRequest("http://localhost/api/inspiration/posts"),
    );
    assert.equal(list.status, 200);
    const payload = (await list.json()) as {
      posts: Array<{
        id: string;
        aiGenerated: boolean;
        liked: boolean;
        saved: boolean;
      }>;
    };
    const visible = payload.posts.find((item) => item.id === post.id);
    assert.equal(visible?.aiGenerated, true);
    assert.equal(visible?.liked, true);
    assert.equal(visible?.saved, true);
    assert.doesNotMatch(
      JSON.stringify(payload),
      /@example\.invalid|fictional\.webp/,
    );
    await prisma.inspirationPost.update({
      where: { id: post.id },
      data: {
        title: "Call 416-555-1234",
        caption: "Email person@example.invalid",
        imageAlt: "123 Main Street",
      },
    });
    await prisma.inspirationComment.create({
      data: {
        postId: post.id,
        authorId: homeowner,
        body: "Visit example.com",
        status: "published",
      },
    });
    const redacted = await posts.GET(
      new NextRequest("http://localhost/api/inspiration/posts"),
    );
    assert.doesNotMatch(
      JSON.stringify(await redacted.json()),
      /416-555-1234|person@example\.invalid|123 Main Street/,
    );
    const commentList = await comments.GET(
      new NextRequest(`http://localhost${path}/comments`),
      { params: { slug: post.slug } },
    );
    assert.doesNotMatch(
      JSON.stringify(await commentList.json()),
      /example\.com/,
    );
    assert.equal((await act({ action: "block" })).status, 200);
    assert.equal((await act({ action: "like", active: true })).status, 404);
    assert.equal(
      (
        await comments.POST(
          jsonRequest(`${path}/comments`, "POST", { body: "Another idea." }),
          { params: { slug: post.slug } },
        )
      ).status,
      404,
    );
    const blockedList = await posts.GET(
      new NextRequest("http://localhost/api/inspiration/posts"),
    );
    const blockedPayload = (await blockedList.json()) as {
      posts: Array<{ id: string }>;
    };
    assert.equal(
      blockedPayload.posts.some((item) => item.id === post.id),
      false,
    );
    console.log(
      "Isolated PostgreSQL Feed submission, moderation, interaction and privacy tests passed",
    );
  } finally {
    await prisma.inspirationModerationEvent.deleteMany({
      where: { moderatorId: admin },
    });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
