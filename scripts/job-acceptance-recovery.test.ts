import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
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
const board = readFileSync("app/contractor/jobs/page.tsx", "utf8");
assert.match(board, /job\.acceptedByCurrentContractor[\s\S]*onClick=\{\(\) => acceptJob\(job\.id, undefined, true\)\}/);
assert.match(board, /Open Conversation/);

type Lead = {
  id: string;
  title: string;
  homeownerId: string;
  homeowner: { name: string; email: string };
  category: string;
  budget: string;
  isSeeded: boolean;
  status: string;
  published: boolean;
  acceptedContractors: string;
  claimed: boolean;
  claimedBy: string | null;
  claimedAt: Date | null;
  contractorId: string | null;
  maxContractors: number;
};
type Acceptance = {
  id: string;
  leadId: string;
  contractorId: string;
  status: string;
  message: string | null;
  createdAt: Date;
};
type Conversation = { id: string; jobId: string; homeownerId: string; contractorId: string };
type Message = {
  conversationId: string;
  content: string;
  senderId: string;
  senderRole: string;
  receiverId: string;
  receiverRole: string;
};
type Notice = { userId: string; type: string; relatedId: string; payload: { conversationId: string } };
type State = { lead: Lead; acceptances: Acceptance[]; conversations: Conversation[]; messages: Message[]; notices: Notice[] };

function fixture() {
  let state: State = {
    lead: {
      id: "job", title: "Test project", homeownerId: "homeowner",
      homeowner: { name: "Homeowner", email: "fictional@example.test" },
      category: "Painting", budget: "$100", isSeeded: false,
      status: "open", published: true, acceptedContractors: "[]",
      claimed: false, claimedBy: null, claimedAt: null, contractorId: null,
      maxContractors: 3,
    },
    acceptances: [], conversations: [], messages: [], notices: [],
  };
  let failure = "";
  let pending = 0;
  let access = true;
  let active = true;
  let emails = 0;
  let casConflict = false;
  let tail = Promise.resolve();

  const prisma = {
    lead: { findUnique: async () => structuredClone(state.lead) },
    user: { findUnique: async ({ where }: { where: { id: string } }) =>
      ({ id: where.id, email: "fictional@example.test", name: "Contractor", role: "contractor", isActive: active }) },
    contractorProfile: { findUnique: async () => ({ companyName: "Example", trade: "Painting" }) },
    $transaction: async <T>(fn: (tx: ReturnType<typeof transaction>) => Promise<T>): Promise<T> => {
      let release = () => {};
      const previous = tail;
      tail = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      const draft = structuredClone(state);
      try {
        const result = await fn(transaction(draft));
        state = draft;
        return result;
      } finally {
        release();
      }
    },
  };

  function transaction(draft: State) {
    return {
      lead: {
        findUnique: async () => structuredClone(draft.lead),
        updateMany: async ({ where, data }: { where: Partial<Lead>; data: Partial<Lead> }) => {
          if (casConflict) return { count: 0 };
          for (const [key, value] of Object.entries(where)) {
            const actual = draft.lead[key as keyof Lead];
            if (actual instanceof Date && value instanceof Date) {
              if (actual.getTime() !== value.getTime()) return { count: 0 };
            } else if (actual !== value) return { count: 0 };
          }
          Object.assign(draft.lead, data);
          return { count: 1 };
        },
      },
      jobAcceptance: {
        findUnique: async ({ where }: { where: { leadId_contractorId: { contractorId: string } } }) =>
          draft.acceptances.find((item) => item.contractorId === where.leadId_contractorId.contractorId) ?? null,
        count: async () => draft.acceptances.filter((item) => ["accepted", "quoted", "selected"].includes(item.status)).length,
        create: async ({ data }: { data: Omit<Acceptance, "id" | "createdAt"> }) => {
          const item = { ...data, id: `acceptance-${draft.acceptances.length + 1}`, createdAt: new Date() };
          draft.acceptances.push(item);
          return item;
        },
        update: async ({ where, data }: { where: { id: string }; data: Partial<Acceptance> }) => {
          const item = draft.acceptances.find((entry) => entry.id === where.id);
          assert.ok(item);
          Object.assign(item, data);
          return item;
        },
      },
      conversation: {
        upsert: async ({ create }: { create: Omit<Conversation, "id"> }) => {
          if (failure === "conversation") throw new Error("conversation failure");
          const existing = draft.conversations.find((entry) =>
            entry.jobId === create.jobId && entry.homeownerId === create.homeownerId &&
            entry.contractorId === create.contractorId);
          if (existing) return existing;
          const item = { ...create, id: `conversation-${draft.conversations.length + 1}` };
          draft.conversations.push(item);
          return item;
        },
      },
      conversationMessage: {
        findFirst: async ({ where }: { where: { conversationId: string } }) =>
          draft.messages.find((item) => item.conversationId === where.conversationId) ?? null,
        createMany: async ({ data }: { data: Message[] }) => {
          if (failure === "messages") throw new Error("message failure");
          draft.messages.push(...data);
          return { count: data.length };
        },
      },
      notification: {
        findFirst: async ({ where }: { where: { userId: string; relatedId: string; payload: { equals: string } } }) =>
          draft.notices.find((item) => item.userId === where.userId && item.relatedId === where.relatedId &&
            item.payload.conversationId === where.payload.equals) ?? null,
        create: async ({ data }: { data: Notice }) => {
          if (failure === "notification") throw new Error("notification failure");
          draft.notices.push(data);
          return data;
        },
      },
    };
  }

  const post = (contractorId: string) => vm.runInNewContext(code, {
    prisma,
    resolveAuthUser: async () => ({ user: { dbUserId: contractorId } }),
    canDiscoverMarketplaceTestLead,
    canAccessLead: async () => access,
    hasLeadCreditUnlock: async () => false,
    isGodUser: () => false,
    countPendingAcceptedLeads: async () => pending,
    MAX_PENDING_ACCEPTED_LEADS_PER_CONTRACTOR: 3,
    sendJobAcceptedEmail: async () => { emails++; },
    NextResponse: { json: (body: unknown, options?: { status: number }) => ({ body, status: options?.status ?? 200 }) },
    console: { error: () => {} },
  }) as (request: { json: () => Promise<object> }, options: { params: Promise<{ id: string }> }) =>
    Promise<{ status: number; body: { redirectUrl?: string; pendingAcceptedLeads?: number } }>;

  return {
    run: (id: string, payload: { message?: unknown } = { message: "Hello" }) =>
      post(id)({ json: async () => payload }, { params: Promise.resolve({ id: "job" }) }),
    get state() { return state; },
    get emails() { return emails; },
    setFailure: (value: string) => { failure = value; },
    setPending: (value: number) => { pending = value; },
    setAccess: (value: boolean) => { access = value; },
    setActive: (value: boolean) => { active = value; },
    setConflict: (value: boolean) => { casConflict = value; },
  };
}

test("failed handoffs roll back and retries and duplicates create one acceptance and conversation", async () => {
  for (const stage of ["conversation", "messages", "notification"]) {
    const f = fixture();
    f.setFailure(stage);
    assert.equal((await f.run("contractor-a")).status, 500);
    assert.equal(f.state.lead.status, "open");
    assert.equal(f.state.lead.acceptedContractors, "[]");
    assert.equal(f.state.acceptances.length, 0);
    assert.equal(f.state.conversations.length, 0);
    assert.equal(f.state.messages.length, 0);
    assert.equal(f.state.notices.length, 0);
    f.setFailure("");
    const first = await f.run("contractor-a");
    assert.equal(first.status, 200);
    assert.equal(first.body.redirectUrl, "/messages?conversationId=conversation-1");
    f.setPending(3);
    assert.equal((await f.run("contractor-a")).status, 200);
    assert.equal(f.state.acceptances.length, 1);
    assert.equal(f.state.conversations.length, 1);
    assert.equal(f.state.messages.length, 1);
    assert.equal(f.state.notices.length, 1);
    assert.equal(f.emails, 1);
  }
});

test("old incomplete acceptance recovers at the pending limit without changing its acceptance", async () => {
  const f = fixture();
  Object.assign(f.state.lead, {
    status: "reviewing", claimed: true, acceptedContractors: '["contractor-a"]',
    claimedBy: "contractor-a", contractorId: "contractor-a",
  });
  f.state.acceptances.push({
    id: "old", leadId: "job", contractorId: "contractor-a",
    status: "accepted", message: "Original", createdAt: new Date(),
  });
  f.setPending(3);
  const responses = await Promise.all([
    f.run("contractor-a", { message: "Replacement" }),
    f.run("contractor-a", { message: "Replacement" }),
  ]);
  assert.deepEqual(responses.map((response) => response.status), [200, 200]);
  assert.equal(f.state.acceptances.length, 1);
  assert.equal(f.state.acceptances[0]?.message, "Original");
  assert.equal(f.state.conversations.length, 1);
  assert.equal(f.state.messages.length, 1);
  assert.equal(f.state.messages[0]?.content, "Original");
  assert.equal(f.state.notices.length, 1);
  assert.equal(f.emails, 0);
});

test("only a contractor's actual message is created, with its identity retained on retries", async () => {
  const f = fixture();
  assert.equal((await f.run("contractor-a", { message: "  I can visit Tuesday.\nThanks!  " })).status, 200);
  assert.equal(f.state.acceptances[0]?.message, "I can visit Tuesday.\nThanks!");
  assert.equal(f.state.messages[0]?.content, "I can visit Tuesday.\nThanks!");
  assert.equal(f.state.messages[0]?.senderId, "contractor-a");
  assert.equal(f.state.messages[0]?.senderRole, "contractor");
  assert.equal(f.state.messages[0]?.receiverId, "homeowner");
  assert.equal(f.state.messages[0]?.receiverRole, "homeowner");
  assert.equal((await f.run("contractor-a", { message: "Changed on retry" })).status, 200);
  assert.equal(f.state.messages.length, 1);
  assert.equal(f.state.messages[0]?.content, "I can visit Tuesday.\nThanks!");

  for (const payload of [{}, { message: "" }, { message: " \n " }, { message: null }]) {
    const empty = fixture();
    assert.equal((await empty.run("contractor-a", payload)).status, 200);
    assert.equal(empty.state.acceptances[0]?.message, null);
    const retries = await Promise.all([
      empty.run("contractor-a", { message: "Not the original" }),
      empty.run("contractor-a", { message: "Not the original" }),
    ]);
    assert.ok(retries.every((response) => response.status === 200));
    assert.equal(empty.state.messages.length, 0);
    assert.equal(empty.state.conversations.length, 1);
    assert.equal(empty.state.notices.length, 1);
    assert.equal(empty.emails, 1);
  }
  const invalid = fixture();
  assert.equal((await invalid.run("contractor-a", { message: 123 })).status, 400);
  assert.equal(invalid.state.acceptances.length, 0);
});

test("retry leaves existing historical conversation messages untouched", async () => {
  const f = fixture();
  assert.equal((await f.run("contractor-a")).status, 200);
  f.state.messages.push({
    conversationId: f.state.conversations[0]!.id,
    senderId: "homeowner",
    senderRole: "homeowner",
    receiverId: "contractor-a",
    receiverRole: "contractor",
    content: "Existing historical message",
  });
  const before = structuredClone(f.state.messages);
  assert.equal((await f.run("contractor-a")).status, 200);
  assert.deepEqual(f.state.messages, before);
});

test("the job board sends an empty optional message without substituting its example", async () => {
  const boardSource = ts.createSourceFile("page.tsx", board, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let action: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(boardSource) === "acceptJob") action = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(boardSource);
  assert.ok(action);
  const actionCode = ts.transpileModule(`(${action.getText(boardSource)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  let payload: { message?: string } = {};
  const accept = vm.runInNewContext(actionCode, {
    jobs: [{ id: "job", category: "Painting", hasAccess: true }],
    user: { id: "contractor-a", email: "fictional@example.test" },
    canAcceptJob: () => true,
    setAccepting: () => {},
    fetch: async (_url: string, options: { body: string }) => {
      payload = JSON.parse(options.body);
      return { ok: false, json: async () => ({ error: "Test response" }) };
    },
    toast: { error: () => {}, warning: () => {} },
    console: { error: () => {} },
  }) as (id: string, data?: { message?: string }) => Promise<void>;
  await accept("job", { message: "" });
  assert.equal(payload.message, "");
  await accept("job", { message: "Personal note" });
  assert.equal(payload.message, "Personal note");
  assert.match(board, /placeholder="I'm interested in this project/);
});

test("concurrent contractors respect three slots and duplicate requests do not create extra records", async () => {
  const f = fixture();
  const responses = await Promise.all(["a", "a", "b", "c", "d"].map((id) => f.run(id)));
  assert.equal(responses.filter((response) => response.status === 200).length, 4);
  assert.equal(responses.filter((response) => response.status === 409).length, 1);
  assert.equal(f.state.acceptances.length, 3);
  assert.equal(f.state.conversations.length, 3);
  assert.equal(f.state.messages.length, 3);
  assert.equal(f.state.notices.length, 3);
  assert.equal(f.emails, 3);
  assert.equal(JSON.parse(f.state.lead.acceptedContractors).length, 3);
});

test("permissions, founder test isolation and conditional-update conflicts remain enforced", async () => {
  const f = fixture();
  f.setActive(false);
  assert.equal((await f.run("contractor-a")).status, 403);
  f.setActive(true);
  f.setAccess(false);
  assert.equal((await f.run("contractor-a")).status, 403);
  f.setAccess(true);
  assert.equal((await f.run("homeowner")).status, 403);
  f.setConflict(true);
  assert.equal((await f.run("contractor-a")).status, 409);
  assert.equal(f.state.acceptances.length, 0);
  f.setConflict(false);
  const oldHomeowner = process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID;
  const oldContractor = process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID;
  try {
    process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID = "test-homeowner-db-id";
    process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID = "test-contractor-db-id";
    Object.assign(f.state.lead, { isSeeded: true, homeownerId: "test-homeowner-db-id", title: "[QX TEST] Test project" });
    assert.equal((await f.run("unrelated-contractor")).status, 404);
    assert.equal((await f.run("test-contractor-db-id")).status, 200);
    assert.equal(f.emails, 0);
  } finally {
    if (oldHomeowner === undefined) delete process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID;
    else process.env.MARKETPLACE_TEST_HOMEOWNER_USER_ID = oldHomeowner;
    if (oldContractor === undefined) delete process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID;
    else process.env.MARKETPLACE_TEST_CONTRACTOR_USER_ID = oldContractor;
  }
});
