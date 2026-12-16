import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { getAssistantNavigationIntent, getContractorOfficeNavigationIntent } from "../lib/ai-assistant-navigation";
import { saveAssistantVisualizerHandoff, takeAssistantVisualizerHandoff } from "../lib/assistant-visualizer-handoff";
import { buildAssistantHistory, buildAssistantProjectBrief } from "../lib/assistant-conversation";

const source = ts.createSourceFile("AIAssistantPopup.tsx", readFileSync("components/AIAssistantPopup.tsx", "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const page = source.statements.find((node): node is ts.FunctionDeclaration =>
  ts.isFunctionDeclaration(node) && node.name?.text === "AssistantSession");
assert.ok(page?.body);
const handlers = page.body.statements.filter((node): node is ts.VariableStatement =>
  ts.isVariableStatement(node) && node.declarationList.declarations.some((declaration) =>
    ["handleSendMessage", "handleActionClick"].includes(declaration.name.getText(source))));
assert.equal(handlers.length, 2);
const code = ts.transpileModule(`${handlers.map((node) => node.getText(source)).join("\n")}\n({ handleSendMessage, handleActionClick });`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText;

test("assistant hands a requested design to the existing visualizer without generating", async () => {
  type Action = { label: string; href: string; draft?: string; ownerId?: string };
  type Message = { role: string; content: string; actions?: Action[] };
  let messages: Message[] = [];
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
  const navigations: string[] = [];
  const context = {
    inputValue: "Visualize my kitchen with white cabinets",
    projectNotes: "Keep the existing layout.", messages: [],
    assistantPhotos: [], assistantBusy: false, photoUploadBusy: false,
    isSignedIn: true, authUser: { id: "owner-1" }, guidedAiEnabled: true, userType: "homeowner",
    setMessages: (update: (previous: Message[]) => Message[]) => { messages = update(messages); },
    setInputValue: () => {}, setIsOpen: () => {},
    router: { push: (href: string) => navigations.push(href) }, pathname: "/homeowner/dashboard",
    getAssistantNavigationIntent, saveAssistantVisualizerHandoff, buildAssistantHistory, buildAssistantProjectBrief, sessionStorage: storage,
    fetch: () => { throw new Error("Visualization must not be generated automatically"); },
  };
  const { handleSendMessage, handleActionClick } = vm.runInNewContext(code, context) as {
    handleSendMessage: () => Promise<void>;
    handleActionClick: (href: string, label: string, draft?: string, ownerId?: string) => void;
  };
  await handleSendMessage();
  const action = messages[1]?.actions?.[0];
  assert.ok(action);
  assert.equal(action.href, "#visualizer-description");
  assert.equal(data.size, 0);
  handleActionClick(action.href, action.label, action.draft, action.ownerId);
  assert.deepEqual(navigations, ["/visualizer?assistantDraft=1"]);
  assert.deepEqual(takeAssistantVisualizerHandoff(storage, "owner-1"), {
    status: "ready", description: `Keep the existing layout.\n${context.inputValue}`,
  });

  context.authUser = { id: "owner-2" };
  handleActionClick(action.href, action.label, action.draft, action.ownerId);
  assert.equal(data.size, 0);
  assert.equal(navigations.length, 1);
  assert.match(messages[messages.length - 1]?.content ?? "", /same account/);
  handleActionClick("/#instant-quote", "Estimate");
  assert.equal(navigations[1], "/#instant-quote");
});

test("contractor must confirm before a request that could spend AI credits", async () => {
  let fetches = 0;
  const context = {
    inputValue: "Help me prepare my quote",
    assistantPhotos: [], assistantBusy: false, photoUploadBusy: false,
    isSignedIn: true, authUser: { id: "contractor-1" }, guidedAiEnabled: true, userType: "contractor",
    getAssistantNavigationIntent, getContractorOfficeNavigationIntent,
    window: { confirm: () => false },
    fetch: () => { fetches++; },
  };
  const { handleSendMessage } = vm.runInNewContext(code, context) as { handleSendMessage: () => Promise<void> };
  await handleSendMessage();
  assert.equal(fetches, 0);
});

test("contractor approves the displayed maximum before the assistant can spend", async () => {
  for (const approve of [false, true]) {
    const requests: Array<Record<string, unknown>> = [];
    const confirmations: string[] = [];
    type Message = { role: string; content: string };
    let messages: Message[] = [];
    const context = {
      inputValue: "Help prepare my quote", projectNotes: "", messages: [],
      assistantPhotos: [], assistantBusy: false, photoUploadBusy: false,
      isSignedIn: true, authUser: { id: "contractor-1" }, guidedAiEnabled: true, userType: "contractor",
      assistantEstimateId: null, assistantQuoteId: null, assistantProjectId: null, assistantJobId: null,
      assistantProfileContext: null, assistantContractorQuoteId: null,
      getAssistantNavigationIntent, getContractorOfficeNavigationIntent, buildAssistantHistory,
      crypto: { randomUUID: () => "same-request" },
      setMessages: (update: (previous: Message[]) => Message[]) => { messages = update(messages); },
      setInputValue: () => {}, setAssistantBusy: () => {},
      window: { confirm: (message: string) => { confirmations.push(message); return confirmations.length === 1 || approve; } },
      fetch: async (_url: string, init: RequestInit) => {
        requests.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return requests.length === 1
          ? { ok: false, json: async () => ({ code: "AI_APPROVAL_REQUIRED", maxCredits: 12 }) }
          : { ok: true, json: async () => ({ reply: "Draft guidance", chargedAiCredits: 5, remainingAiCredits: 20 }) };
      },
    };
    const { handleSendMessage } = vm.runInNewContext(code, context) as { handleSendMessage: () => Promise<void> };
    await handleSendMessage();
    assert.match(confirmations[1] ?? "", /12 AI credits/);
    assert.equal(requests.length, approve ? 2 : 1);
    if (approve) {
      assert.equal(requests[1]?.approvedMaxCredits, 12);
      assert.equal(requests[1]?.requestId, requests[0]?.requestId);
      assert.match(messages.at(-1)?.content ?? "", /AI credits charged: 5\. AI credits remaining: 20/);
    } else {
      assert.match(messages.at(-1)?.content ?? "", /No credits were reserved or charged/);
    }
  }
});

test("contractor office navigation gives guidance without AI spending or automatic navigation", async () => {
  for (const [inputValue, href] of [
    ["Open my Virtual Office", "/contractor/dashboard"],
    ["How do I set up my contractor profile?", "/profile"],
    ["Find jobs that fit my service area", "/contractor/jobs"],
    ["Open my quotes", "/contractor/quotes"],
    ["Open my customers", "/contractor/customers"],
    ["How can I manage my customers?", "/contractor/customers"],
    ["Open my calendar", "/contractor/appointments"],
    ["Schedule an appointment", "/contractor/appointments"],
    ["Open my finances", "/profile?tab=accepted-jobs"],
    ["Open expenses and receipts", "/profile?tab=accepted-jobs"],
    ["How can I understand project profitability?", "/profile?tab=accepted-jobs"],
    ["Open my AutoPilot settings", "/contractor/settings"],
  ] as const) {
    type Message = { role: string; content: string; actions?: Array<{ href: string }> };
    let messages: Message[] = [];
    const context = {
      inputValue, assistantPhotos: [], assistantBusy: false, photoUploadBusy: false,
      isSignedIn: true, guidedAiEnabled: true, userType: "contractor",
      getAssistantNavigationIntent, getContractorOfficeNavigationIntent,
      setMessages: (update: (previous: Message[]) => Message[]) => { messages = update(messages); },
      setInputValue: () => {},
      window: { confirm: () => { throw new Error("Navigation must not request AI spending"); } },
      fetch: () => { throw new Error("Navigation must not call AI"); },
    };
    const { handleSendMessage } = vm.runInNewContext(code, context) as { handleSendMessage: () => Promise<void> };
    await handleSendMessage();
    assert.equal(messages[1]?.actions?.[0]?.href, href);
  }
  assert.equal(getContractorOfficeNavigationIntent("How should I follow up with my customers?"), null);
});

test("homeowner navigation stays free and routes to existing workflows", async () => {
  for (const [inputValue, href] of [
    ["Where can I start a photo estimate?", "/#estimator-tool"],
    ["Post my renovation job", "/create-lead"],
    ["Find contractors for my project", "/contractors"],
    ["How do I compare quotes?", "/homeowner/quotes"],
    ["Open my saved projects", "/homeowner/saved-projects"],
    ["Can I view my estimate history?", "/homeowner/estimates"],
    ["Help me navigate this website", "/#estimator-tool"],
  ] as const) {
    type Message = { role: string; content: string; actions?: Array<{ href: string }> };
    let messages: Message[] = [];
    const context = {
      inputValue, assistantPhotos: [], assistantBusy: false, photoUploadBusy: false,
      isSignedIn: true, authUser: { id: "homeowner-1", role: "homeowner" }, guidedAiEnabled: true, userType: "homeowner",
      getAssistantNavigationIntent, getContractorOfficeNavigationIntent,
      setMessages: (update: (previous: Message[]) => Message[]) => { messages = update(messages); },
      setInputValue: () => {},
      window: { confirm: () => { throw new Error("Navigation must not request AI spending"); } },
      fetch: () => { throw new Error("Navigation must not call AI"); },
    };
    const { handleSendMessage } = vm.runInNewContext(code, context) as { handleSendMessage: () => Promise<void> };
    await handleSendMessage();
    assert.equal(messages[1]?.actions?.[0]?.href, href);
  }
});

test("guests are directed to sign in before private homeowner workspaces", async () => {
  for (const inputValue of [
    "Open my saved projects",
    "How do I compare quotes?",
    "Can I view my estimate history?",
  ]) {
    type Message = { role: string; content: string; actions?: Array<{ href: string }> };
    let messages: Message[] = [];
    const context = {
      inputValue, assistantPhotos: [], assistantBusy: false, photoUploadBusy: false,
      isSignedIn: false, authUser: null, guidedAiEnabled: true, userType: null,
      getAssistantNavigationIntent, getContractorOfficeNavigationIntent,
      setMessages: (update: (previous: Message[]) => Message[]) => { messages = update(messages); },
      setInputValue: () => {},
      window: { confirm: () => { throw new Error("Navigation must not request AI spending"); } },
      fetch: () => { throw new Error("Private navigation must not call AI"); },
    };
    const { handleSendMessage } = vm.runInNewContext(code, context) as { handleSendMessage: () => Promise<void> };
    await handleSendMessage();
    assert.equal(messages[1]?.actions?.[0]?.href, "/sign-in");
  }
});

test("shared photo and Passport navigation does not call AI or request credits", async () => {
  for (const [userType, inputValue, href] of [
    ["contractor", "Open my shared progress photos", "/profile?tab=accepted-jobs"],
    ["homeowner", "Show my shared photos", "/homeowner/jobs"],
    ["homeowner", "Open my renovation passport", "/homeowner/saved-projects"],
    ["homeowner", "Show my property history", "/homeowner/saved-projects"],
  ] as const) {
    type Message = { role: string; content: string; actions?: Array<{ href: string }> };
    let messages: Message[] = [];
    const context = {
      inputValue, assistantPhotos: [], assistantBusy: false, photoUploadBusy: false,
      isSignedIn: true, guidedAiEnabled: true, userType,
      getAssistantNavigationIntent, getContractorOfficeNavigationIntent,
      setMessages: (update: (previous: Message[]) => Message[]) => { messages = update(messages); },
      setInputValue: () => {},
      window: { confirm: () => { throw new Error("Navigation must not request AI spending"); } },
      fetch: () => { throw new Error("Navigation must not call AI"); },
    };
    const { handleSendMessage } = vm.runInNewContext(code, context) as { handleSendMessage: () => Promise<void> };
    await handleSendMessage();
    assert.equal(messages[1]?.actions?.[0]?.href, href);
  }
});

test("contractor office navigation does not discard an attached photo", async () => {
  for (const inputValue of ["Open my customers", "Open my shared progress photos"]) {
    let confirmations = 0;
    const context = {
      inputValue, assistantPhotos: [{ id: "photo" }], assistantBusy: false, photoUploadBusy: false,
      isSignedIn: true, guidedAiEnabled: true, userType: "contractor",
      getAssistantNavigationIntent, getContractorOfficeNavigationIntent,
      window: { confirm: () => { confirmations++; return false; } },
      fetch: () => { throw new Error("Declined AI request must not execute"); },
    };
    const { handleSendMessage } = vm.runInNewContext(code, context) as { handleSendMessage: () => Promise<void> };
    await handleSendMessage();
    assert.equal(confirmations, 1);
  }
});

test("saving edits to a private job draft does not publish or replace photos", async () => {
  const draftHandlers = page.body!.statements.filter((node): node is ts.VariableStatement =>
    ts.isVariableStatement(node) && node.declarationList.declarations.some((declaration) =>
      ["saveJobDraft", "handleSaveJobDraft"].includes(declaration.name.getText(source))));
  assert.equal(draftHandlers.length, 2);
  const draftCode = ts.transpileModule(`${draftHandlers.map((node) => node.getText(source)).join("\n")}\nhandleSaveJobDraft;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const requests: { url: string; init: RequestInit }[] = [];
  const save = vm.runInNewContext(draftCode, {
    jobDraft: { id: "p1", title: "Kitchen", description: "New cabinets", category: "kitchen", city: "Toronto", province: "ON", zipCode: null, budget: null, photos: ["private"] },
    fetch: async (url: string, init: RequestInit) => { requests.push({ url, init }); return { ok: true }; },
    setAssistantBusy: () => {}, setMessages: () => {},
  }) as () => Promise<void>;
  await save();
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.url, "/api/saved-projects");
  assert.equal(requests[0]?.init.method, "PUT");
  const body = JSON.parse(String(requests[0]?.init.body)) as Record<string, unknown>;
  assert.equal("photos" in body, false);
  assert.equal("status" in body, false);
});
