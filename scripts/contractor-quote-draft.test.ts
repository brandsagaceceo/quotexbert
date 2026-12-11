import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

const requests: Array<Record<string, unknown>> = [];
let mode: "approval" | "success" | "unconfirmed" = "approval";
mock("@/app/api/ai/assistant/route", {
  POST: async (request: Request) => {
    requests.push(await request.json());
    if (mode === "approval") {
      return Response.json({ code: "AI_APPROVAL_REQUIRED", maxCredits: 5 }, { status: 409 });
    }
    return Response.json(mode === "success"
      ? { reply: "<script>unsafe</script>", chargedAiCredits: 3, remainingAiCredits: 7, followUpQuestions: ["Confirm scope"] }
      : { reply: "Missing charge details" });
  },
});
const route = require("../app/api/ai-quote/generate/route") as typeof import("../app/api/ai-quote/generate/route");
const { NextRequest } = require("next/server") as typeof import("next/server");
const details = {
  projectType: "Kitchen", description: "Replace cabinets", companyName: "Example",
  requestId: "00000000-0000-4000-8000-000000000001",
};
function request(body: unknown) {
  return new NextRequest("http://localhost/api/ai-quote/generate", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
}

async function main() {
  assert.equal((await route.POST(request({ ...details, description: "" }))).status, 400);
  assert.equal((await route.POST(request({ ...details, description: "x".repeat(1201) }))).status, 413);
  assert.equal(requests.length, 0);
  const preview = await route.POST(request(details));
  assert.equal(preview.status, 409);
  assert.equal((await preview.json()).maxCredits, 5);
  assert.equal(requests[0]?.contractorOnly, true);
  assert.equal(requests[0]?.approvedMaxCredits, undefined);
  mode = "success";
  const response = await route.POST(request({ ...details, approvedMaxCredits: 5 }));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.quote, "<script>unsafe</script>");
  assert.equal(result.chargedAiCredits, 3);
  assert.equal(result.remainingAiCredits, 7);
  assert.equal(requests[1]?.approvedMaxCredits, 5);
  assert.equal(requests[1]?.requestId, requests[0]?.requestId);
  assert.deepEqual(requests[1]?.messages, requests[0]?.messages);
  mode = "unconfirmed";
  const uncertain = await route.POST(request({ ...details, approvedMaxCredits: 5 }));
  assert.equal(uncertain.status, 503);
  assert.match((await uncertain.json()).error, /credit history/);
  console.log("Contractor quote drafts use the existing assistant approval and metering response");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
