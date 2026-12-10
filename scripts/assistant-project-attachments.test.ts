import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = ts.createSourceFile("route.ts", readFileSync("app/api/saved-projects/route.ts", "utf8"), ts.ScriptTarget.Latest, true);
const handler = source.statements.find((node): node is ts.FunctionDeclaration =>
  ts.isFunctionDeclaration(node) && node.name?.text === "PUT");
assert.ok(handler);
const code = ts.transpileModule(`${handler.getText(source).replace("export ", "")}\nPUT;`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText;

test("attaching owned results preserves projects and rejects unauthorized or conflicting changes", async () => {
  let signedIn = true;
  let ownsProject = true;
  let ownsResult = true;
  let conflict = false;
  let projectEstimate: string | null = null;
  let projectImages = '["existing-design"]';
  const updates: Array<{ where: Record<string, unknown>; data: Record<string, unknown> }> = [];
  const put = vm.runInNewContext(code, {
    resolveHomeownerIdentity: async () => signedIn
      ? { success: true, user: { dbUserId: "owner-1" }, homeownerIds: ["owner-1"] }
      : { success: false, error: "Sign in", status: 401 },
    NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }) },
    privatePhotosBelongTo: () => true,
    isMarketplaceTestHomeowner: () => false,
    prisma: {
      savedProject: {
        findFirst: async ({ where }: { where: { homeownerId: { in: string[] } } }) => {
          assert.equal(where.homeownerId.in.join(","), "owner-1");
          return ownsProject ? { photos: "[]", visualizerImages: projectImages, aiEstimateId: projectEstimate } : null;
        },
        updateMany: async (update: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          updates.push(update);
          return { count: conflict ? 0 : 1 };
        },
      },
      aIEstimate: { findFirst: async ({ where }: { where: { homeownerId: { in: string[] } } }) => {
        assert.equal(where.homeownerId.in.join(","), "owner-1");
        return ownsResult ? { id: "estimate-1" } : null;
      } },
      visualizerGeneration: { findFirst: async ({ where }: { where: { userId: { in: string[] } } }) => {
        assert.equal(where.userId.in.join(","), "owner-1");
        return ownsResult ? { afterImageUrl: "new-design" } : null;
      } },
    },
    console,
  }) as (request: { json: () => Promise<object> }) => Promise<{ status: number; body: { success?: boolean } }>;
  const send = (body: object) => put({ json: async () => body });

  signedIn = false;
  assert.equal((await send({ id: "project-1", attachEstimateId: "estimate-1" })).status, 401);
  signedIn = true;
  ownsProject = false;
  assert.equal((await send({ id: "project-1", attachEstimateId: "estimate-1" })).status, 404);
  ownsProject = true;
  ownsResult = false;
  assert.equal((await send({ id: "project-1", attachGenerationId: "other-design" })).status, 404);
  assert.equal((await send({ id: "project-1", attachEstimateId: "other-estimate" })).status, 404);
  ownsResult = true;
  assert.equal((await send({ id: "project-1", attachEstimateId: "estimate-1", status: "posted" })).status, 400);
  projectEstimate = "different-estimate";
  assert.equal((await send({ id: "project-1", attachEstimateId: "estimate-1" })).status, 409);
  assert.equal(updates.length, 0);

  projectEstimate = null;
  assert.equal((await send({ id: "project-1", attachEstimateId: "estimate-1" })).status, 200);
  assert.equal(updates[0]?.data.aiEstimateId, "estimate-1");
  assert.equal(updates[0]?.where.aiEstimateId, null);
  assert.equal((await send({ id: "project-1", attachGenerationId: "generation-1" })).status, 200);
  assert.equal(updates[1]?.where.visualizerImages, projectImages);
  assert.equal(updates[1]?.data.visualizerImages, '["existing-design","new-design"]');
  conflict = true;
  assert.equal((await send({ id: "project-1", attachGenerationId: "generation-1" })).status, 409);
  projectImages = "invalid";
  assert.equal((await send({ id: "project-1", attachGenerationId: "generation-1" })).status, 409);
});
