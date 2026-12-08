import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { canDiscoverMarketplaceTestLead } from "../lib/marketplace-test-isolation";

const source = ts.createSourceFile(
  "route.ts",
  readFileSync("app/api/jobs/[id]/accept/route.ts", "utf8"),
  ts.ScriptTarget.Latest,
  true,
);
const declarations = ["parseAcceptedContractors", "POST"].map((name) => {
  const declaration = source.statements.find(
    (node): node is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(node) && node.name?.text === name,
  );
  assert.ok(declaration);
  return declaration.getText(source).replace(/^export\s+/, "");
});
const code = ts.transpileModule(`${declarations.join("\n")}\nPOST`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText;

async function main() {
  const marker = process.env.QX_JOB_TEST_MARKER ?? "";
  assert.match(marker, /^[0-9a-f]{32}$/);
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55439");
  assert.equal(url.username, "qx_local_test");
  assert.equal(url.pathname, `/qx_job_${marker}`);
  const guard = await prisma.$queryRaw<Array<{ identity: string; database: string }>>`
    SELECT identity, current_database() AS database FROM qx_job_guard.identity
  `;
  assert.deepEqual(guard, [{ identity: marker, database: `qx_job_${marker}` }]);

  const suffix = randomUUID();
  const homeowner = `homeowner-${suffix}`;
  const contractors = [`a-${suffix}`, `b-${suffix}`, `c-${suffix}`, `d-${suffix}`] as const;
  await prisma.user.createMany({
    data: [
      { id: homeowner, email: `${homeowner}@example.invalid`, role: "homeowner" },
      ...contractors.map((id) => ({ id, email: `${id}@example.invalid`, role: "contractor" })),
    ],
  });
  const createJob = (id: string) => prisma.lead.create({
    data: { id, title: "Fictional project", description: "Test", category: "Painting", homeownerId: homeowner, status: "open", published: true },
  });
  let failure = "";
  let emails = 0;
  const facade = {
    lead: prisma.lead,
    user: prisma.user,
    contractorProfile: prisma.contractorProfile,
    $transaction: <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
      prisma.$transaction((tx) => fn(new Proxy(tx, {
        get(target, property, receiver) {
          if (property === "conversation" && failure === "conversation") {
            return new Proxy(target.conversation, {
              get(delegate, method, delegateReceiver) {
                if (method === "upsert") return async () => { throw new Error("Injected conversation failure"); };
                return Reflect.get(delegate, method, delegateReceiver);
              },
            });
          }
          if (property === "conversationMessage" && failure === "messages") {
            return new Proxy(target.conversationMessage, {
              get(delegate, method, delegateReceiver) {
                if (method === "createMany") return async () => { throw new Error("Injected message failure"); };
                return Reflect.get(delegate, method, delegateReceiver);
              },
            });
          }
          if (property === "notification" && failure === "notification") {
            return new Proxy(target.notification, {
              get(delegate, method, delegateReceiver) {
                if (method === "create") return async () => { throw new Error("Injected notification failure"); };
                return Reflect.get(delegate, method, delegateReceiver);
              },
            });
          }
          return Reflect.get(target, property, receiver);
        },
      }))),
  };
  const run = (id: string, jobId: string, pending = 0, message: string | null = "Fictional") => {
    const handler = vm.runInNewContext(code, {
      prisma: facade,
      resolveAuthUser: async () => ({ user: { dbUserId: id } }),
      canDiscoverMarketplaceTestLead,
      canAccessLead: async () => true,
      hasLeadCreditUnlock: async () => false,
      isGodUser: () => false,
      countPendingAcceptedLeads: async () => pending,
      MAX_PENDING_ACCEPTED_LEADS_PER_CONTRACTOR: 3,
      sendJobAcceptedEmail: async () => { emails++; },
      NextResponse: { json: (body: unknown, options?: { status: number }) => ({ body, status: options?.status ?? 200 }) },
      console: { error: () => {} },
    }) as (request: { json: () => Promise<object> }, options: { params: Promise<{ id: string }> }) =>
      Promise<{ status: number; body: { redirectUrl?: string } }>;
    return handler({ json: async () => ({ message }) }, { params: Promise.resolve({ id: jobId }) });
  };
  const assertCounts = async (jobId: string, expected: number) => {
    assert.equal(await prisma.jobAcceptance.count({ where: { leadId: jobId } }), expected);
    assert.equal(await prisma.conversation.count({ where: { jobId } }), expected);
    assert.equal(await prisma.conversationMessage.count({ where: { conversation: { jobId } } }), expected * 2);
    assert.equal(await prisma.notification.count({ where: { relatedId: jobId, type: "JOB_ACCEPTED" } }), expected);
  };

  for (const stage of ["conversation", "messages", "notification"]) {
    const jobId = `${stage}-${suffix}`;
    await createJob(jobId);
    failure = stage;
    assert.equal((await run(contractors[0], jobId)).status, 500);
    await assertCounts(jobId, 0);
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: jobId } });
    assert.equal(lead.status, "open");
    assert.equal(lead.acceptedContractors, "[]");
    failure = "";
    assert.equal((await run(contractors[0], jobId, 0, "  I can visit Tuesday.  ")).status, 200);
    assert.equal((await run(contractors[0], jobId, 3, "Changed on retry")).status, 200);
    await assertCounts(jobId, 1);
    const sent = await prisma.conversationMessage.findFirstOrThrow({
      where: { conversation: { jobId }, senderId: contractors[0] },
    });
    assert.equal(sent.content, "I can visit Tuesday.");
    assert.equal(sent.senderRole, "contractor");
    assert.equal(sent.receiverId, homeowner);
    assert.equal(sent.receiverRole, "homeowner");
  }

  const legacyJob = `legacy-${suffix}`;
  await createJob(legacyJob);
  await prisma.lead.update({
    where: { id: legacyJob },
    data: { status: "reviewing", claimed: true, claimedBy: contractors[0], contractorId: contractors[0], acceptedContractors: JSON.stringify([contractors[0]]) },
  });
  await prisma.jobAcceptance.create({ data: { leadId: legacyJob, contractorId: contractors[0], status: "accepted", message: "Original" } });
  failure = "conversation";
  assert.equal((await run(contractors[0], legacyJob, 3)).status, 500);
  assert.equal(await prisma.jobAcceptance.count({ where: { leadId: legacyJob } }), 1);
  assert.equal(await prisma.conversation.count({ where: { jobId: legacyJob } }), 0);
  failure = "";
  const legacyResults = await Promise.all([run(contractors[0], legacyJob, 3), run(contractors[0], legacyJob, 3)]);
  assert.ok(legacyResults.every((response) => response.status === 200));
  await assertCounts(legacyJob, 1);
  assert.equal((await prisma.jobAcceptance.findFirstOrThrow({ where: { leadId: legacyJob } })).message, "Original");
  assert.equal((await prisma.conversationMessage.findFirstOrThrow({
    where: { conversation: { jobId: legacyJob }, senderId: contractors[0] },
  })).content, "Original");

  const emptyJob = `empty-${suffix}`;
  await createJob(emptyJob);
  assert.equal((await run(contractors[0], emptyJob, 0, "  ")).status, 200);
  await assertCounts(emptyJob, 1);
  assert.equal((await prisma.conversationMessage.findFirstOrThrow({
    where: { conversation: { jobId: emptyJob }, senderId: contractors[0] },
  })).content, `Hello! I've accepted your project "Fictional project". I'm interested in providing you with a quote. Let's discuss the details so I can give you an accurate estimate.`);

  const partialJob = `partial-${suffix}`;
  await createJob(partialJob);
  await prisma.lead.update({
    where: { id: partialJob },
    data: { status: "reviewing", claimed: true, claimedBy: contractors[0], contractorId: contractors[0], acceptedContractors: JSON.stringify([contractors[0]]) },
  });
  await prisma.jobAcceptance.create({ data: { leadId: partialJob, contractorId: contractors[0], status: "accepted" } });
  const partialConversation = await prisma.conversation.create({
    data: { jobId: partialJob, homeownerId: homeowner, contractorId: contractors[0] },
  });
  await prisma.notification.create({
    data: { userId: homeowner, type: "JOB_ACCEPTED", title: "Test", message: "Test", relatedId: partialJob, payload: { conversationId: partialConversation.id } },
  });
  assert.equal((await run(contractors[0], partialJob, 3)).status, 200);
  await assertCounts(partialJob, 1);

  const raceJob = `race-${suffix}`;
  await createJob(raceJob);
  const candidates = [contractors[0], contractors[0], contractors[1], contractors[2], contractors[3]];
  const firstResults = await Promise.all(candidates.map((id) => run(id, raceJob)));
  assert.ok(firstResults.every((response) => response.status === 200 || response.status === 409));
  for (const id of contractors) await run(id, raceJob);
  await assertCounts(raceJob, 3);
  const raceLead = await prisma.lead.findUniqueOrThrow({ where: { id: raceJob } });
  assert.equal(new Set(JSON.parse(raceLead.acceptedContractors)).size, 3);
  assert.equal(emails, 7);
  console.log("job acceptance PostgreSQL rollback and concurrency tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
