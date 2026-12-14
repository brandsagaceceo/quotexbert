import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import vm from "node:vm";
import { build, type Plugin } from "esbuild";
import { Prisma } from "@prisma/client";
import {
  marketingIntakeEnabled,
  parseMarketingInquiry,
  parseMarketingReview,
} from "../lib/marketing/inquiries";
import { readMarketingJson } from "../lib/marketing/request";

const valid = {
  requestKey: "b5e3b13e-a86c-41ed-9e66-7142fd722aca",
  companyName: "Fixture Tools",
  contactName: "QA User",
  contactEmail: "fixture@example.test",
  businessCategory: "supplier",
  serviceArea: "Ottawa",
  audience: "contractors",
  placements: ["job_board"],
  budget: "Undecided",
  details: "A fictional campaign inquiry.",
  nonCompetingConfirmed: true,
};

test("intake validates business policy, placements, contact and dates", () => {
  assert.ok(parseMarketingInquiry(valid));
  for (const change of [
    { businessCategory: "contractor" },
    { nonCompetingConfirmed: false },
    { placements: ["job_board", "job_board"] },
    { placements: ["unknown"] },
    { contactEmail: "not-an-email" },
    { requestKey: "invalid" },
    { details: "x".repeat(2001) },
  ])
    assert.equal(parseMarketingInquiry({ ...valid, ...change }), null);
  assert.ok(
    parseMarketingReview({
      status: "reviewing",
      note: "Manual review",
      proposedPackage: "",
      followUpAt: "2026-12-20",
    }),
  );
  assert.equal(
    parseMarketingReview({
      status: "published",
      note: "x",
      proposedPackage: "",
      followUpAt: "",
    }),
    null,
  );
  assert.equal(
    parseMarketingReview({
      status: "reviewing",
      note: "x",
      proposedPackage: "",
      followUpAt: "2026-02-31",
    }),
    null,
  );
});

test("intake is default-off and production requires independent approval", () => {
  const keys = [
    "MARKETING_INTAKE_ENABLED",
    "MARKETING_DATABASE_READY",
    "MARKETING_INTAKE_LIVE_APPROVED",
    "QUOTEXBERT_PREVIEW_ISOLATED",
    "VERCEL_ENV",
  ] as const;
  const saved = keys.map((key) => process.env[key]);
  try {
    for (const key of keys) delete process.env[key];
    assert.equal(marketingIntakeEnabled(), false);
    process.env.MARKETING_INTAKE_ENABLED = "true";
    process.env.MARKETING_DATABASE_READY = "true";
    process.env.VERCEL_ENV = "preview";
    assert.equal(marketingIntakeEnabled(), false);
    process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
    assert.equal(marketingIntakeEnabled(), true);
    process.env.VERCEL_ENV = "production";
    assert.equal(marketingIntakeEnabled(), false);
    process.env.MARKETING_INTAKE_LIVE_APPROVED = "true";
    assert.equal(marketingIntakeEnabled(), true);
  } finally {
    keys.forEach((key, index) => {
      if (saved[index] === undefined) delete process.env[key];
      else process.env[key] = saved[index];
    });
  }
});

test("request parsing rejects cross-origin, malformed and oversized bodies", async () => {
  const request = (body: string, origin = "https://example.test") =>
    new Request("https://example.test/api", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body,
    });
  assert.equal(
    (await readMarketingJson(request("{}", "https://other.test"))).error
      ?.status,
    403,
  );
  assert.equal(
    (
      await readMarketingJson(
        request(JSON.stringify({ value: "x".repeat(17000) })),
      )
    ).error?.status,
    413,
  );
  assert.equal((await readMarketingJson(request("{}"))).error, undefined);
});

test("authenticated inquiry ownership and administrator review remain isolated", async () => {
  let actor: string | null = "owner-a";
  let admin = false;
  let active = true;
  const records: Array<Record<string, any>> = [];
  const activities: Array<Record<string, any>> = [];
  const images: Array<Record<string, any>> = [];
  const deletedPaths: string[] = [];
  const prisma = {
    user: { findUnique: async () => ({ isActive: active }) },
    marketingInquiry: {
      count: async ({ where }: any) =>
        records.filter((row) => row.ownerId === where.ownerId).length,
      create: async ({ data }: any) => {
        if (records.some((row) => row.requestKey === data.requestKey)) {
          throw new Prisma.PrismaClientKnownRequestError("duplicate", {
            code: "P2002",
            clientVersion: "test",
          });
        }
        const row = {
          ...data,
          id: `inq-${records.length + 1}`,
          status: "submitted",
          createdAt: new Date(),
        };
        records.push(row);
        return { id: row.id, status: row.status };
      },
      findMany: async ({ where }: any) =>
        where
          ? records
              .filter((row) => row.ownerId === where.ownerId)
              .map(({ id, companyName, status, createdAt }) => ({
                id,
                companyName,
                status,
                createdAt,
                images: [],
              }))
          : records,
      findFirst: async ({ where }: any) =>
        records.find(
          (row) =>
            row.id === where.id &&
            row.ownerId === where.ownerId &&
            ["submitted", "reviewing", "contacted"].includes(row.status),
        ) || null,
      update: async ({ where, data }: any) => {
        const row = records.find((item) => item.id === where.id);
        if (!row) throw new Error("not found");
        Object.assign(row, data);
        return { id: row.id };
      },
    },
    marketingInquiryImage: {
      count: async ({ where }: any) =>
        images.filter((image) => image.inquiryId === where.inquiryId).length,
      create: async ({ data }: any) => {
        const row = {
          ...data,
          id: `image-${images.length + 1}`,
          reviewStatus: "pending",
          createdAt: new Date(),
        };
        images.push(row);
        return {
          id: row.id,
          kind: row.kind,
          reviewStatus: row.reviewStatus,
          createdAt: row.createdAt,
        };
      },
      findFirst: async ({ where }: any) =>
        images.find((image) => {
          const record = records.find((item) => item.id === image.inquiryId);
          return (
            image.id === where.id &&
            (!where.inquiryId || image.inquiryId === where.inquiryId) &&
            (!where.reviewStatus ||
              image.reviewStatus === where.reviewStatus) &&
            (!where.inquiry?.ownerId ||
              record?.ownerId === where.inquiry.ownerId) &&
            (!where.inquiry?.status ||
              record?.status === where.inquiry.status) &&
            (!where.inquiry?.businessCategory ||
              where.inquiry.businessCategory.in.includes(
                record?.businessCategory,
              ))
          );
        }) || null,
      updateMany: async ({ where, data }: any) => {
        const row = images.find(
          (image) =>
            image.id === where.id && image.reviewStatus === where.reviewStatus,
        );
        const parent = records.find((item) => item.id === row?.inquiryId);
        if (!row || parent?.status !== where.inquiry.status)
          return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
      delete: async ({ where }: any) => {
        const index = images.findIndex((image) => image.id === where.id);
        if (index < 0) throw new Error("not found");
        images.splice(index, 1);
      },
    },
    marketingInquiryActivity: {
      create: async ({ data }: any) => {
        activities.push(data);
      },
    },
    $executeRaw: async () => 1,
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run(prisma),
  };
  const mocks: Record<string, unknown> = {
    "@/lib/prisma": { prisma },
    "@/lib/server-auth": {
      resolveAuthUser: async () =>
        actor
          ? { user: { dbUserId: actor } }
          : { error: "Unauthorized", status: 401 },
    },
    "@/lib/seo/admin-auth": {
      resolveSeoAdmin: async () => (admin ? { id: "admin" } : null),
    },
    "@/lib/inspiration/media": {
      uploadInspirationImage: async () =>
        "inspiration-submissions/owner-a/image.webp",
      deleteInspirationImage: async (path: string) => {
        deletedPaths.push(path);
      },
      getInspirationImage: async () => ({
        blob: { contentType: "image/webp" },
        stream: new Response("fixture").body,
      }),
    },
  };
  const plugin: Plugin = {
    name: "test-dependencies",
    setup(builder) {
      builder.onResolve(
        {
          filter:
            /^@\/lib\/(prisma|server-auth|seo\/admin-auth|inspiration\/media)$/,
        },
        (args) => ({ path: args.path, namespace: "fixture" }),
      );
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
        contents: `module.exports = globalThis.mocks[${JSON.stringify(args.path)}]`,
        loader: "js",
      }));
    },
  };
  async function load(entry: string) {
    const result = await build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: "cjs",
      platform: "node",
      packages: "external",
      plugins: [plugin],
      tsconfig: "tsconfig.json",
    });
    const exports = {};
    const context = {
      module: { exports },
      exports,
      require: createRequire(import.meta.url),
      process,
      console,
      Request,
      Response,
      URL,
      TextDecoder,
      Uint8Array,
      File,
      Buffer,
      mocks,
    };
    const output = result.outputFiles[0];
    assert.ok(output);
    vm.runInNewContext(output.text, context);
    type Params = { params: { id: string; imageId?: string } };
    return context.module.exports as {
      GET: (r?: Request, params?: Params) => Promise<Response>;
      POST: (r: Request, params?: Params) => Promise<Response>;
      PATCH: (r: Request, params?: Params) => Promise<Response>;
      DELETE: (r: Request, params?: Params) => Promise<Response>;
    };
  }
  const saved = { ...process.env };
  try {
    Object.assign(process.env, {
      MARKETING_INTAKE_ENABLED: "true",
      MARKETING_DATABASE_READY: "true",
      MARKETING_IMAGE_UPLOADS_ENABLED: "true",
      QUOTEXBERT_PREVIEW_ISOLATED: "true",
      VERCEL_ENV: "preview",
    });
    const userRoute = await load("app/api/marketing/inquiries/route.ts");
    const adminRoute = await load("app/api/admin/marketing/inquiries/route.ts");
    const uploadRoute = await load(
      "app/api/marketing/inquiries/[id]/images/route.ts",
    );
    const imageRoute = await load(
      "app/api/marketing/inquiries/[id]/images/[imageId]/route.ts",
    );
    const reviewRoute = await load(
      "app/api/admin/marketing/images/[id]/route.ts",
    );
    const post = (body: unknown) =>
      new Request("https://example.test/api", {
        method: "POST",
        headers: {
          origin: "https://example.test",
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
    actor = null;
    assert.equal((await userRoute.POST(post(valid))).status, 401);
    actor = "owner-a";
    assert.equal(
      (await userRoute.POST(post({ ...valid, businessCategory: "contractor" })))
        .status,
      400,
    );
    assert.equal((await userRoute.POST(post(valid))).status, 201);
    assert.equal((await userRoute.POST(post(valid))).status, 409);
    const imagePost = (rights: boolean) => {
      const form = new FormData();
      form.set(
        "file",
        new File(["fictional-image"], "logo.png", { type: "image/png" }),
      );
      form.set("kind", "logo");
      form.set("rightsConfirmed", String(rights));
      return new Request("https://example.test/api", {
        method: "POST",
        headers: { origin: "https://example.test" },
        body: form,
      });
    };
    assert.equal(
      (await uploadRoute.POST(imagePost(false), { params: { id: "inq-1" } }))
        .status,
      400,
    );
    assert.equal(
      (await uploadRoute.POST(imagePost(true), { params: { id: "inq-1" } }))
        .status,
      201,
    );
    for (let i = 0; i < 5; i++)
      images.push({ id: `extra-${i}`, inquiryId: "inq-1" });
    assert.equal(
      (await uploadRoute.POST(imagePost(true), { params: { id: "inq-1" } }))
        .status,
      429,
    );
    assert.equal(
      deletedPaths.length,
      1,
      "failed uploads remove unlinked private images",
    );
    actor = "owner-b";
    const own = await (await userRoute.GET()).json();
    assert.equal(own.inquiries.length, 0);
    assert.equal((await adminRoute.GET()).status, 403);
    assert.equal(
      (
        await reviewRoute.PATCH(
          post({ decision: "approved", note: "x", eligibilityVerified: true }),
          { params: { id: "image-1" } },
        )
      ).status,
      403,
    );
    assert.equal(
      (await uploadRoute.POST(imagePost(true), { params: { id: "inq-1" } }))
        .status,
      404,
    );
    assert.equal(
      (
        await imageRoute.GET(new Request("https://example.test/api"), {
          params: { id: "inq-1", imageId: "image-1" },
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await imageRoute.DELETE(
          new Request("https://example.test/api", {
            method: "DELETE",
            headers: { origin: "https://example.test" },
          }),
          { params: { id: "inq-1", imageId: "image-1" } },
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await adminRoute.PATCH(
          post({
            id: "inq-1",
            status: "closed",
            note: "x",
            proposedPackage: "",
            followUpAt: "",
          }),
        )
      ).status,
      403,
    );
    admin = true;
    active = false;
    assert.equal((await adminRoute.GET()).status, 403);
    active = true;
    assert.equal(
      (
        await imageRoute.GET(new Request("https://example.test/api"), {
          params: { id: "inq-1", imageId: "image-1" },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await adminRoute.PATCH(
          post({
            id: "inq-1",
            status: "reviewing",
            note: "Verify eligibility",
            proposedPackage: "",
            followUpAt: "",
          }),
        )
      ).status,
      200,
    );
    assert.equal(records[0]?.status, "reviewing");
    assert.equal(activities[0]?.adminId, "admin");
    assert.equal(activities[0]?.note, "Verify eligibility");
    const decision = {
      decision: "approved",
      note: "Verified rights and eligibility",
      eligibilityVerified: true,
    };
    assert.equal(
      (
        await reviewRoute.PATCH(
          post({ ...decision, eligibilityVerified: false }),
          { params: { id: "image-1" } },
        )
      ).status,
      400,
    );
    assert.equal(
      (await reviewRoute.PATCH(post(decision), { params: { id: "image-1" } }))
        .status,
      200,
    );
    assert.equal(images[0]?.reviewStatus, "approved");
    assert.equal(
      activities[1]?.note,
      "Creative approved: Verified rights and eligibility",
    );
    assert.equal(
      (await reviewRoute.PATCH(post(decision), { params: { id: "image-1" } }))
        .status,
      409,
    );
    process.env.MARKETING_INTAKE_ENABLED = "false";
    process.env.MARKETING_IMAGE_UPLOADS_ENABLED = "false";
    actor = "owner-a";
    assert.equal((await userRoute.GET()).status, 200);
    assert.equal((await userRoute.POST(post(valid))).status, 503);
    assert.equal(
      (
        await imageRoute.DELETE(
          new Request("https://example.test/api", {
            method: "DELETE",
            headers: { origin: "https://other.test" },
          }),
          { params: { id: "inq-1", imageId: "image-1" } },
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await imageRoute.DELETE(
          new Request("https://example.test/api", {
            method: "DELETE",
            headers: { origin: "https://example.test" },
          }),
          { params: { id: "inq-1", imageId: "image-1" } },
        )
      ).status,
      200,
    );
    assert.equal(
      images.some((image) => image.id === "image-1"),
      false,
    );
    assert.equal(deletedPaths.length, 2);
  } finally {
    for (const key of [
      "MARKETING_INTAKE_ENABLED",
      "MARKETING_DATABASE_READY",
      "MARKETING_IMAGE_UPLOADS_ENABLED",
      "QUOTEXBERT_PREVIEW_ISOLATED",
      "VERCEL_ENV",
    ]) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});
