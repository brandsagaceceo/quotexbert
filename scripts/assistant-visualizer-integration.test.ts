import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { getAssistantNavigationIntent } from "../lib/ai-assistant-navigation";
import { saveAssistantVisualizerHandoff, takeAssistantVisualizerHandoff } from "../lib/assistant-visualizer-handoff";

const source = ts.createSourceFile("AIAssistantPopup.tsx", readFileSync("components/AIAssistantPopup.tsx", "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const page = source.statements.find((node): node is ts.FunctionDeclaration =>
  ts.isFunctionDeclaration(node) && node.name?.text === "AIAssistantPopup");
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
    assistantPhotos: [], assistantBusy: false, photoUploadBusy: false,
    isSignedIn: true, authUser: { id: "owner-1" }, guidedAiEnabled: true,
    setMessages: (update: (previous: Message[]) => Message[]) => { messages = update(messages); },
    setInputValue: () => {}, setIsOpen: () => {},
    router: { push: (href: string) => navigations.push(href) }, pathname: "/homeowner/dashboard",
    getAssistantNavigationIntent, saveAssistantVisualizerHandoff, sessionStorage: storage,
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
    status: "ready", description: context.inputValue,
  });

  context.authUser = { id: "owner-2" };
  handleActionClick(action.href, action.label, action.draft, action.ownerId);
  assert.equal(data.size, 0);
  assert.equal(navigations.length, 1);
  assert.match(messages[messages.length - 1]?.content ?? "", /same account/);
  handleActionClick("/#instant-quote", "Estimate");
  assert.equal(navigations[1], "/#instant-quote");
});
