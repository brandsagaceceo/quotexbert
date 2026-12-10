import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { canUploadConversationImages, conversationImageFromAttachments } from "../lib/conversations/attachments";

const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let actor = "homeowner";
let uploads = 0;
let reads = 0;
let autoPilotCalls = 0;
let savedBytes = Buffer.alloc(0);
let storedAttachments = "";
let shouldFailCreate = false;
let simulateConcurrentCommit = false;
let path = "";
let storedMessage: { id: string; conversationId: string; senderId: string; receiverId: string; type: string; attachments: string; content: string; sender: { name: string; email: string }; receiver: { name: string; email: string } } | null = null;
const requestId = "00000000-0000-4000-8000-000000000001";
const conversation = {
  id: "conversation",
  homeownerId: "homeowner", contractorId: "contractor",
  homeowner: { id: "homeowner" }, contractor: { id: "contractor" },
  job: { homeownerId: "homeowner", isSeeded: false, title: "Kitchen" },
};
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/upload", {
  uploadConversationImage: async (bytes: Buffer, id: string, type: string, fingerprint: string) => {
    assert.equal(id, "conversation"); assert.equal(type, "image/png");
    uploads++; savedBytes = Buffer.from(bytes); path = `conversation-images/conversation/photo_${fingerprint}.png`; return path;
  },
  getConversationImage: async (pathname: string) => {
    assert.equal(pathname, path); reads++;
    return { blob: { contentType: "image/png" }, stream: new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(savedBytes)); controller.close(); },
    }) };
  },
});
const prisma = {
    user: {
      findFirst: async ({ where }: { where: { OR: Array<{ id?: string }> } }) => {
        const id = where.OR[0]?.id;
        return id ? { id } : null;
      },
      findUnique: async () => ({ notifyMessageInApp: false, notifyMessageEmail: false }),
    },
    conversation: {
      findUnique: async () => conversation,
      update: async () => ({}),
    },
    conversationMessage: {
      findMany: async () => storedAttachments ? [{ id: "message", content: "Please review", attachments: storedAttachments }] : [],
      findUnique: async ({ where }: { where: { id: string } }) => storedMessage?.id === where.id ? storedMessage : null,
      findFirst: async ({ where }: { where: { id?: string; conversationId: string; attachments?: string } }) =>
        where.id === "message" && where.conversationId === "conversation" && storedAttachments
          ? { attachments: storedAttachments, conversation }
          : null,
      create: async ({ data }: { data: { id: string; conversationId: string; senderId: string; receiverId: string; attachments: string; content: string; type: string } }) => {
        if (shouldFailCreate) throw new Error("database write failed");
        storedAttachments = data.attachments;
        storedMessage = { ...data, sender: { name: "Homeowner", email: "example.test" }, receiver: { name: "Contractor", email: "example.test" } };
        return storedMessage;
      },
    },
};
mock("@/lib/prisma", {
  prisma: { ...prisma, $transaction: async (run: (tx: typeof prisma) => Promise<unknown>) => {
    const result = await run(prisma);
    if (simulateConcurrentCommit) throw new Error("concurrent unique conflict");
    return result;
  } },
});
mock("@/lib/email-notifications", { sendEmailNotification: async () => { throw new Error("unexpected email"); } });
mock("@/lib/analytics", { logEventServer: async () => {} });
mock("@/lib/responseTime", { updateContractorResponseTime: async () => {} });
mock("@/lib/contractor-autopilot/runner", { processContractorAutoPilotMessage: async () => { autoPilotCalls++; } });
const messages = require("../app/api/conversations/[id]/messages/route") as typeof import("../app/api/conversations/[id]/messages/route");
const image = require("../app/api/conversations/[id]/messages/[messageId]/image/route") as typeof import("../app/api/conversations/[id]/messages/[messageId]/image/route");
const inbox = require("../app/api/threads/[threadId]/messages/route") as typeof import("../app/api/threads/[threadId]/messages/route");
const params = { params: Promise.resolve({ id: "conversation" }) };
const imageParams = { params: Promise.resolve({ id: "conversation", messageId: "message" }) };

async function main() {
  const bytes = await sharp({ create: { width: 1200, height: 900, channels: 3, background: "red" } }).png().toBuffer();
  const send = (id = requestId, content = "Please review") => {
    const form = new FormData();
    form.set("senderId", "homeowner"); form.set("receiverId", "contractor"); form.set("content", content); form.set("requestId", id);
    form.set("image", new File([new Uint8Array(bytes)], "photo.png", { type: "image/png" }));
    return new NextRequest("http://localhost/api/conversations/conversation/messages", { method: "POST", body: form });
  };
  process.env.CONVERSATION_IMAGES_ENABLED = "true";
  process.env.VERCEL_ENV = "preview";
  delete process.env.QUOTEXBERT_PREVIEW_ISOLATED;
  delete process.env.CONVERSATION_IMAGES_PREVIEW_ENABLED;
  assert.equal(canUploadConversationImages(), false);
  assert.equal((await messages.POST(send(), params)).status, 503);
  assert.equal(uploads, 0);
  assert.equal((await messages.GET(new NextRequest("http://localhost/messages"), params)).headers.get("X-Conversation-Image-Uploads"), "disabled");
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONVERSATION_IMAGES_PREVIEW_ENABLED = "true";
  actor = "outsider";
  assert.equal((await messages.POST(send(), params)).status, 403);
  assert.equal(uploads, 0);
  actor = "homeowner";
  const invalidForm = new FormData();
  invalidForm.set("senderId", "homeowner"); invalidForm.set("receiverId", "contractor"); invalidForm.set("content", "Photo");
  invalidForm.set("requestId", requestId);
  invalidForm.set("image", new File(["not an image"], "invalid.png", { type: "image/png" }));
  assert.equal((await messages.POST(new NextRequest("http://localhost/messages", { method: "POST", body: invalidForm }), params)).status, 400);
  assert.equal(uploads, 0);
  assert.equal((await messages.GET(new NextRequest("http://localhost/messages"), params)).headers.get("X-Conversation-Image-Uploads"), "enabled");
  const result = await messages.POST(send(), params);
  assert.equal(result.status, 201);
  assert.deepEqual(savedBytes, bytes);
  assert.equal(conversationImageFromAttachments(storedAttachments, "conversation"), path);
  assert.equal(conversationImageFromAttachments(storedAttachments, "other"), null);
  assert.equal(autoPilotCalls, 0);
  assert.equal((await messages.POST(send(), params)).status, 200);
  assert.equal(uploads, 1);
  assert.equal((await messages.POST(send(requestId, "Changed text"), params)).status, 409);
  assert.equal(uploads, 1);
  simulateConcurrentCommit = true;
  assert.equal((await messages.POST(send("00000000-0000-4000-8000-000000000003"), params)).status, 200);
  simulateConcurrentCommit = false;
  actor = "outsider";
  assert.equal((await image.GET(new NextRequest("http://localhost/image"), imageParams)).status, 404);
  assert.equal(reads, 0);
  actor = "contractor";
  const original = await image.GET(new NextRequest("http://localhost/image"), imageParams);
  assert.equal(original.status, 200);
  assert.equal(original.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), bytes);
  const inboxResponse = await inbox.GET(new NextRequest("http://localhost/api/threads/conversation/messages"), {
    params: Promise.resolve({ threadId: "conversation" }),
  });
  assert.equal(inboxResponse.status, 200);
  const inboxResult = await inboxResponse.json();
  assert.equal(inboxResult.messages[0].imageConversationId, "conversation");
  assert.equal(inboxResult.messages[0].attachments, undefined);
  const thumbnail = await image.GET(new NextRequest("http://localhost/image?variant=thumbnail"), imageParams);
  assert.equal(thumbnail.headers.get("content-type"), "image/webp");
  assert.equal((await sharp(Buffer.from(await thumbnail.arrayBuffer())).metadata()).width, 960);
  storedAttachments = JSON.stringify(["conversation-images/other/photo.png"]);
  const readsBeforeInvalid = reads;
  assert.equal((await image.GET(new NextRequest("http://localhost/image"), imageParams)).status, 404);
  assert.equal(reads, readsBeforeInvalid);
  actor = "homeowner";
  storedAttachments = "";
  shouldFailCreate = true;
  assert.equal((await messages.POST(send("00000000-0000-4000-8000-000000000002"), params)).status, 500);
  process.env.VERCEL_ENV = "production";
  delete process.env.CONVERSATION_IMAGES_LIVE_APPROVED;
  assert.equal(canUploadConversationImages(), false);
  console.log("Conversation image authorization, originals and gates checks passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
