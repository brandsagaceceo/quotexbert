import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import {
  queueEstimateForSignIn,
  resumePendingEstimate,
  uploadEstimatePhotos as uploadPhotos,
} from "../lib/estimate-handoff";
import { privatePhotoPath } from "../lib/private-photo-path";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  failWrites = false;
  get length() {
    return this.values.size;
  }
  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }
  clear() {
    this.values.clear();
  }
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new Error("Fixture storage full");
    this.values.set(key, value);
  }
}

const storage = new MemoryStorage();
const key = "pending_save_estimate";
const payload = {
  description: "Test renovation",
  minCost: 100,
  maxCost: 200,
  confidence: 80,
  images: [],
};
const originalFetch = globalThis.fetch;
const originalStorage = Object.getOwnPropertyDescriptor(
  globalThis,
  "localStorage",
);
const reply = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function main() {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: storage,
  });
  queueEstimateForSignIn(payload);
  const firstRaw = storage.getItem(key);
  globalThis.fetch = async () =>
    reply({ success: false, error: "Fixture storage unavailable" }, 503);
  await assert.rejects(
    resumePendingEstimate("owner-1"),
    /Fixture storage unavailable/,
  );
  assert.equal(
    storage.getItem(key),
    firstRaw,
    "failed saves retain the exact queued request",
  );
  globalThis.fetch = async () => {
    throw new Error("Fixture offline");
  };
  await assert.rejects(
    resumePendingEstimate("owner-1"),
    /remains in this browser/,
  );
  assert.equal(storage.getItem(key), firstRaw);
  globalThis.fetch = async () => reply({ success: true });
  await assert.rejects(resumePendingEstimate("owner-1"), /not confirmed/);
  assert.equal(
    storage.getItem(key),
    firstRaw,
    "success without a saved record must not clear the queue",
  );

  storage.setItem(key, JSON.stringify(payload));
  const requestIds: string[] = [];
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { clientRequestId: string };
    requestIds.push(body.clientRequestId);
    return requestIds.length === 1
      ? reply({ success: false, error: "Fixture retry" }, 503)
      : reply({ success: true, estimate: { id: body.clientRequestId } });
  };
  await assert.rejects(resumePendingEstimate("owner-1"), /Fixture retry/);
  assert.ok(
    storage.getItem(key)?.includes("clientRequestId"),
    "legacy caches receive a durable request identifier before POST",
  );
  assert.equal(await resumePendingEstimate("owner-1"), true);
  assert.equal(
    requestIds[0],
    requestIds[1],
    "retries reuse the same request identifier",
  );
  assert.equal(storage.getItem(key), null);

  queueEstimateForSignIn(payload);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    await gate;
    return reply({ success: true, estimate: { id: "fixture-saved" } });
  };
  const first = resumePendingEstimate("owner-1");
  const second = resumePendingEstimate("owner-1");
  await Promise.resolve();
  assert.equal(calls, 1, "concurrent mount effects share one request");
  queueEstimateForSignIn({ ...payload, description: "A newer test estimate" });
  const newerRaw = storage.getItem(key);
  release();
  await Promise.all([first, second]);
  assert.equal(
    storage.getItem(key),
    newerRaw,
    "an older completion cannot remove a newer queued estimate",
  );

  storage.setItem(key, "{bad-json");
  await assert.rejects(resumePendingEstimate("owner-1"), /could not be read/);
  assert.equal(storage.getItem(key), "{bad-json");
  storage.failWrites = true;
  assert.throws(() => queueEstimateForSignIn(payload), /Fixture storage full/);
  assert.equal(storage.getItem(key), "{bad-json");
  storage.failWrites = false;
  storage.clear();

  const photo = "data:image/jpeg;base64,YQ==";
  const privatePhoto = "/api/private-photo?pathname=homeowner-photos%2Fowner-1%2Ffixture.jpg";
  queueEstimateForSignIn({ ...payload, handoffPhotos: [photo] });
  let photoUploads = 0;
  let savedPhotoRequest: Record<string, unknown> | undefined;
  globalThis.fetch = async (input, init) => {
    if (input === photo) return new Response(new Blob(["a"], { type: "image/jpeg" }));
    if (input === "/api/upload") {
      photoUploads++;
      return reply({ files: [privatePhoto] });
    }
    savedPhotoRequest = JSON.parse(String(init?.body));
    return reply({ success: false, error: "Fixture save failed" }, 503);
  };
  await assert.rejects(resumePendingEstimate("owner-1"), /Fixture save failed/);
  assert.deepEqual(JSON.parse(storage.getItem(key) || "{}").handoffPhotos, [privatePhoto]);
  assert.deepEqual(savedPhotoRequest?.images, [privatePhoto]);
  assert.equal(savedPhotoRequest?.imageCount, 1);
  assert.equal("handoffPhotos" in (savedPhotoRequest || {}), false);
  globalThis.fetch = async (_input, init) => {
    assert.deepEqual(JSON.parse(String(init?.body)).images, [privatePhoto]);
    return reply({ success: true, estimate: { id: "saved" } });
  };
  assert.equal(await resumePendingEstimate("owner-1"), true);
  assert.equal(photoUploads, 1, "retry reuses the already uploaded private photo");
  assert.equal(storage.getItem(key), null);

  queueEstimateForSignIn({ ...payload, handoffPhotos: [photo] });
  globalThis.fetch = async (input) =>
    input === photo
      ? new Response(new Blob(["a"], { type: "image/jpeg" }))
      : reply({ error: "Fixture private upload failed" }, 503);
  const pendingPhoto = storage.getItem(key);
  await assert.rejects(resumePendingEstimate("owner-1"), /Fixture private upload failed/);
  assert.equal(storage.getItem(key), pendingPhoto, "failed photo uploads preserve the queued estimate");
  storage.clear();

  for (const [filename, name] of [
    [join("app", "page.tsx"), "handleGetContractorBids"],
    [join("app", "landing", "estimate", "page.tsx"), "handleGetBids"],
  ] as const) {
    const source = ts.createSourceFile(
      filename,
      readFileSync(filename, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const initializers: ts.Expression[] = [];
    function findHandler(node: ts.Node) {
      if (
        ts.isVariableDeclaration(node) &&
        node.name.getText(source) === name
      ) {
        if (node.initializer) initializers.push(node.initializer);
        return;
      }
      ts.forEachChild(node, findHandler);
    }
    findHandler(source);
    assert.equal(initializers.length, 1);
    const initializer = initializers[0];
    assert.ok(initializer, "The existing estimate CTA must remain wired");
    const code = ts.transpileModule(`(${initializer.getText(source)})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText;
    for (const signedIn of [false, true]) {
      storage.clear();
      const location = { href: "initial" };
      let errors = 0;
      const handler: unknown = runInNewContext(code, {
        estimateResult: {
          summary: "Test kitchen",
          totals: { total_low: 100, total_high: 200 },
        },
        savedEstimate: null,
        estimatePhotos: [],
        user: { id: "owner-1" },
        isSignedIn: signedIn,
        localStorage: storage,
        window: { location },
        confirm: () => true,
        toast: {
          error: () => {
            errors++;
          },
        },
        trackCTAClick: () => {},
        trackCreateAccountClicked: () => {},
      });
      assert.ok(typeof handler === "function");
      handler();
      assert.equal(
        location.href,
        signedIn ? "/create-lead" : "/sign-up?redirect_url=%2Fcreate-lead",
      );
      const cached = JSON.parse(storage.getItem("estimate_data") || "null") as {
        projectDescription: string;
        min: number;
        max: number;
      };
      assert.deepEqual(
        {
          projectDescription: cached.projectDescription,
          min: cached.min,
          max: cached.max,
        },
        { projectDescription: "Test kitchen", min: 100, max: 200 },
      );
      storage.failWrites = true;
      location.href = "initial";
      handler();
      assert.equal(errors, 1, "storage failure must be visible");
      assert.equal(
        location.href,
        "initial",
        "do not navigate after failing to preserve the estimate",
      );
      assert.equal(storage.getItem("estimate_data"), JSON.stringify(cached));
      storage.failWrites = false;
    }
  }
  const homepageSource = ts.createSourceFile(
    "app/page.tsx",
    readFileSync(join("app", "page.tsx"), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let bidsHandler: ts.Expression | undefined;
  let saveEstimateHandler: ts.Expression | undefined;
  let buildPayload: ts.Expression | undefined;
  function findBidsHandler(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(homepageSource) === "handleGetContractorBids") {
      bidsHandler = node.initializer;
    }
    if (ts.isVariableDeclaration(node) && node.name.getText(homepageSource) === "handleSaveEstimate") {
      saveEstimateHandler = node.initializer;
    }
    if (ts.isVariableDeclaration(node) && node.name.getText(homepageSource) === "buildSaveEstimatePayload") {
      buildPayload = node.initializer;
    }
    ts.forEachChild(node, findBidsHandler);
  }
  findBidsHandler(homepageSource);
  assert.ok(bidsHandler);
  const estimateResult = { summary: "Test kitchen", totals: { total_low: 100, total_high: 200 } };
  const bidsCode = ts.transpileModule(`(${bidsHandler.getText(homepageSource)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  for (const [saved, expected] of [
    [{ result: estimateResult, id: "saved-estimate-id", homeownerId: "owner-1", photos: [privatePhoto] }, "saved-estimate-id"],
    [{ result: {}, id: "older-estimate-id", homeownerId: "owner-1", photos: [] }, undefined],
    [{ result: estimateResult, id: "other-owner-id", homeownerId: "owner-2", photos: [privatePhoto] }, undefined],
  ] as const) {
    const handler = runInNewContext(bidsCode, {
      estimateResult, savedEstimate: saved, estimatePhotos: [], user: { id: "owner-1" }, isSignedIn: true, localStorage: storage,
      window: { location: { href: "" } }, toast: { error: () => {} },
      confirm: () => true, trackCTAClick: () => {}, trackCreateAccountClicked: () => {},
    }) as () => void;
    handler();
    const handoff = JSON.parse(storage.getItem("estimate_data") || "{}");
    assert.equal(handoff.aiEstimateId, expected);
    assert.deepEqual(handoff.handoffPhotos, expected ? [privatePhoto] : []);
  }
  const previousWaitingEstimate = storage.getItem("estimate_data");
  const cancelledLocation = { href: "initial" };
  const cancelledHandler = runInNewContext(bidsCode, {
    estimateResult, savedEstimate: null, estimatePhotos: [], user: { id: "owner-1" }, isSignedIn: true, localStorage: storage,
    window: { location: cancelledLocation }, toast: { error: () => {} }, confirm: () => false,
    trackCTAClick: () => {}, trackCreateAccountClicked: () => {},
  }) as () => void;
  cancelledHandler();
  assert.equal(storage.getItem("estimate_data"), previousWaitingEstimate);
  assert.equal(cancelledLocation.href, "initial");
  storage.clear();

  assert.ok(buildPayload);
  const buildSavePayload = runInNewContext(
    ts.transpileModule(`(${buildPayload.getText(homepageSource)})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText,
    {
      estimateResult: {
        ...estimateResult,
        line_items: [{ name: "Install cabinets", qty: 2, unit: "units", material_cost: 100, labor_cost: 75 }],
      },
    },
  ) as () => { items: unknown };
  assert.deepEqual(JSON.parse(JSON.stringify(buildSavePayload().items)), [{
    category: "Renovation", description: "Install cabinets",
    minCost: 175, maxCost: 175, quantity: 2, unit: "units", notes: null,
  }]);

  assert.ok(saveEstimateHandler);
  const saveCode = ts.transpileModule(`(${saveEstimateHandler.getText(homepageSource)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const sent: Record<string, unknown>[] = [];
  let uploadCount = 0;
  let saved: { id: string; photos: string[] } | undefined;
  globalThis.fetch = async (input, init) => {
    if (input === photo) return new Response(new Blob(["a"], { type: "image/jpeg" }));
    if (input === "/api/upload") {
      uploadCount++;
      return reply({ files: [privatePhoto] });
    }
    sent.push(JSON.parse(String(init?.body)));
    return sent.length === 1
      ? reply({ success: false, error: "Fixture save failed" }, 503)
      : reply({ success: true, estimate: { id: sent[0]?.clientRequestId } });
  };
  const saveHandler = runInNewContext(saveCode, {
    estimateResult, estimatePhotos: [photo], isSignedIn: true, user: { id: "owner-1" },
    estimateSave: { current: null }, crypto, uploadEstimatePhotos: uploadPhotos,
    buildSaveEstimatePayload: () => payload, fetch: globalThis.fetch,
    setSavingEstimate: () => {}, setSavedEstimate: (value: typeof saved) => { saved = value; },
    toast: { error: () => {}, success: () => {} }, trackCTAClick: () => {},
  }) as () => Promise<void>;
  await saveHandler();
  await saveHandler();
  assert.equal(uploadCount, 1, "signed-in retries reuse the private photo");
  assert.equal(sent[0]?.clientRequestId, sent[1]?.clientRequestId);
  assert.deepEqual(sent[1]?.images, [privatePhoto]);
  assert.equal(sent[1]?.imageCount, 1);
  assert.deepEqual(saved?.photos, [privatePhoto]);

  const createLeadSource = ts.createSourceFile(
    "app/create-lead/page.tsx",
    readFileSync(join("app", "create-lead", "page.tsx"), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const effects: ts.Expression[] = [];
  let clearDraft: ts.Expression | undefined;
  let saveProject: ts.Expression | undefined;
  let photoUploadHandler: ts.Expression | undefined;
  let submitLeadHandler: ts.Expression | undefined;
  function findCreateLeadHandlers(node: ts.Node) {
    if (
      ts.isCallExpression(node) &&
      node.expression.getText(createLeadSource) === "useEffect" &&
      node.arguments[0]
    ) {
      effects.push(node.arguments[0]);
    }
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText(createLeadSource) === "clearDraft"
    ) {
      clearDraft = node.initializer;
    }
    if (ts.isVariableDeclaration(node) && node.name.getText(createLeadSource) === "uploadBase64Photos") {
      photoUploadHandler = node.initializer;
    }
    if (ts.isVariableDeclaration(node) && node.name.getText(createLeadSource) === "handleSaveToProfile") {
      saveProject = node.initializer;
    }
    if (ts.isVariableDeclaration(node) && node.name.getText(createLeadSource) === "handleSubmit") {
      submitLeadHandler = node.initializer;
    }
    ts.forEachChild(node, findCreateLeadHandlers);
  }
  findCreateLeadHandlers(createLeadSource);
  assert.ok(
    effects[0] && effects[1] && clearDraft && saveProject &&
      photoUploadHandler && submitLeadHandler,
  );
  const reusePhoto = runInNewContext(
    ts.transpileModule(`(${photoUploadHandler.getText(createLeadSource)})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText,
    { user: { id: "owner-1" }, privatePhotoPath, fetch: () => { throw new Error("Unexpected upload"); } },
  ) as (photos: string[]) => Promise<string[]>;
  assert.deepEqual(Array.from(await reusePhoto([privatePhoto])), [privatePhoto]);
  const compileHandler = (handler: ts.Expression, context: object) =>
    runInNewContext(
      ts.transpileModule(`(${handler.getText(createLeadSource)})`, {
        compilerOptions: { target: ts.ScriptTarget.ES2020 },
      }).outputText,
      context,
    ) as () => void;
  let estimatePostUrl = "";
  let estimatePostBody: Record<string, unknown> | undefined;
  let estimatePostCalls = 0;
  let releaseEstimatePost!: () => void;
  const estimatePostGate = new Promise<void>((resolve) => {
    releaseEstimatePost = resolve;
  });
  const submissionLock = { current: false };
  const submitSavedEstimate = runInNewContext(
    ts.transpileModule(`(${submitLeadHandler.getText(createLeadSource)})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText,
    {
      user: { id: "owner-1" },
      estimatePhotosPending: false,
      submissionInFlight: submissionLock,
      formData: {
        title: "Kitchen renovation",
        description: "Replace cabinets and counters",
        category: "Renovation",
        city: "Toronto",
        province: "ON",
        zipCode: "M5H 2N2",
        budget: "$10,000 - $20,000",
        aiEstimateId: "saved-estimate-id",
      },
      photos: [privatePhoto],
      approvePhotosForPublication: true,
      setError: () => {},
      setFieldErrors: () => {},
      setSuccessMessage: () => {},
      setIsSubmitting: () => {},
      fetch: async (url: string, init: RequestInit) => {
        estimatePostCalls++;
        estimatePostUrl = url;
        estimatePostBody = JSON.parse(String(init.body));
        await estimatePostGate;
        return reply({ success: false, error: "Fixture conflict" }, 409);
      },
      FormData,
      CANADIAN_POSTAL_CODE_REGEX: /^[A-Z]\d[A-Z] \d[A-Z]\d$/,
      process: { env: { NODE_ENV: "test" } },
      console,
      window: {},
    },
  ) as (event: { preventDefault: () => void }) => Promise<void>;
  const submitEvent = { preventDefault: () => {} };
  const firstSubmission = submitSavedEstimate(submitEvent);
  const duplicateSubmission = submitSavedEstimate(submitEvent);
  await Promise.resolve();
  assert.equal(estimatePostCalls, 1, "a repeated submit cannot start a second request");
  releaseEstimatePost();
  await Promise.all([firstSubmission, duplicateSubmission]);
  assert.equal(submissionLock.current, false, "the submit lock clears after completion");
  assert.equal(
    estimatePostUrl,
    "/api/ai-estimates/saved-estimate-id/post",
    "saved AI estimates use the existing transactional posting route",
  );
  assert.deepEqual(estimatePostBody, {
    photos: [privatePhoto],
    approvePhotosForPublication: true,
    jobDetails: {
      title: "Kitchen renovation",
      description: "Replace cabinets and counters",
      category: "Renovation",
      city: "Toronto",
      province: "ON",
      zipCode: "M5H 2N2",
      budget: "$10,000 - $20,000",
    },
  });
  assert.match(
    createLeadSource.getFullText(),
    /href=\{\`\/homeowner\/jobs\/\$\{postedJobId\}\`\}/,
    "the success confirmation links directly to the new job",
  );
  assert.match(createLeadSource.getFullText(), /href="\/profile\?tab=jobs"/);
  const savedDraft = JSON.stringify({ title: "Existing draft" });
  const savedPhotos = JSON.stringify(["private-draft-photo"]);
  const waitingEstimate = JSON.stringify({
    projectDescription: "New kitchen",
    min: 100,
    max: 200,
  });
  const waitingPhotos = JSON.stringify(["data:image/jpeg;base64,fixture"]);
  let pending = false;
  let restored: unknown;
  let uploaded = 0;
  let reloaded = 0;
  let confirmed = false;
  let uploadError = "";
  let photosPending = false;
  let restoredPhotos: string[] = [];
  const context = {
    localStorage: storage,
    crypto,
    loadedSavedData: { current: false },
    draftBlocksEstimate: { current: false },
    uploadingEstimatePhotos: { current: false },
    user: { id: "owner-1" },
    setHasPendingEstimate: (value: boolean) => { pending = value; },
    setEstimatePhotosPending: (value: boolean) => { photosPending = value; },
    setFormData: (value: unknown) => { restored = value; },
    setPhotos: (value: string[] | ((previous: string[]) => string[])) => {
      restoredPhotos = typeof value === "function" ? value(restoredPhotos) : value;
    },
    setSuccessMessage: () => {},
    setError: (message: string) => { uploadError = message; },
    detectCategoryFromDescription: () => "Renovation",
    uploadBase64Photos: async (_photos: string[]): Promise<string[]> => { uploaded++; return ["uploaded-photo"]; },
    setTimeout: () => {},
    confirm: () => confirmed,
    window: { location: { reload: () => { reloaded++; } } },
    get hasPendingEstimate() { return pending; },
    get estimatePhotosPending() { return photosPending; },
    console,
  };
  storage.setItem("create_lead_draft", savedDraft);
  storage.setItem("create_lead_draft_photos", savedPhotos);
  storage.setItem("estimate_data", waitingEstimate);
  storage.setItem("estimate_photos", waitingPhotos);
  const loadDraft = compileHandler(effects[0], context);
  const uploadEstimatePhotos = compileHandler(effects[1], context);
  loadDraft();
  loadDraft();
  uploadEstimatePhotos();
  assert.equal(pending, true);
  assert.equal(JSON.stringify(restored), savedDraft);
  assert.equal(uploaded, 0, "waiting photos must not attach to an older draft");
  assert.equal(storage.getItem("estimate_data"), waitingEstimate);
  assert.equal(storage.getItem("estimate_photos"), waitingPhotos);

  const clearExistingDraft = compileHandler(clearDraft, context);
  clearExistingDraft();
  assert.equal(storage.getItem("create_lead_draft"), savedDraft);
  assert.equal(reloaded, 0);
  confirmed = true;
  clearExistingDraft();
  assert.equal(storage.getItem("create_lead_draft"), null);
  assert.equal(storage.getItem("create_lead_draft_photos"), null);
  assert.equal(storage.getItem("estimate_data"), waitingEstimate);
  assert.equal(storage.getItem("estimate_photos"), waitingPhotos);
  assert.equal(reloaded, 1);

  context.loadedSavedData.current = false;
  loadDraft();
  assert.equal(photosPending, true);
  const cachedEstimate = storage.getItem("estimate_data");
  const handoffId = JSON.parse(cachedEstimate || "{}").handoffId as string;
  assert.ok(handoffId);
  storage.setItem("create_lead_draft", JSON.stringify({ title: "New kitchen", estimateHandoffId: handoffId }));
  context.uploadBase64Photos = async (_photos: string[]) => {
    throw new Error("Fixture photo upload failed");
  };
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    uploadEstimatePhotos();
    await new Promise<void>((resolve) => setImmediate(resolve));
  } finally {
    console.error = originalConsoleError;
  }
  assert.match(uploadError, /retry/);
  assert.equal(storage.getItem("estimate_data"), cachedEstimate);
  assert.equal(storage.getItem("estimate_photos"), waitingPhotos);
  assert.equal(photosPending, true);
  clearExistingDraft();
  assert.ok(storage.getItem("create_lead_draft"), "a failed upload must not allow clearing the retry draft");
  context.loadedSavedData.current = false;
  loadDraft();
  assert.equal(pending, false, "a draft created by this estimate permits photo retry");
  context.uploadBase64Photos = async (_photos: string[]) => { uploaded++; return ["uploaded-photo"]; };
  uploadEstimatePhotos();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(uploaded, 1);
  assert.equal(storage.getItem("estimate_data"), null);
  assert.equal(storage.getItem("estimate_photos"), null);
  assert.equal(photosPending, false);
  assert.ok(restoredPhotos.includes("uploaded-photo"));
  storage.clear();

  storage.setItem("create_lead_draft_photos", savedPhotos);
  storage.setItem("estimate_data", waitingEstimate);
  storage.setItem("estimate_photos", waitingPhotos);
  context.loadedSavedData.current = false;
  loadDraft();
  uploadEstimatePhotos();
  assert.equal(pending, true, "a photo-only draft must also block the import");
  assert.equal(uploaded, 1);
  assert.equal(storage.getItem("estimate_data"), waitingEstimate);
  assert.equal(storage.getItem("estimate_photos"), waitingPhotos);
  storage.clear();

  context.loadedSavedData.current = false;
  storage.setItem("estimate_data", waitingEstimate);
  storage.setItem("estimate_photos", waitingPhotos);
  loadDraft();
  let releaseUpload!: () => void;
  const uploadGate = new Promise<void>((resolve) => { releaseUpload = resolve; });
  context.uploadBase64Photos = async (_photos: string[]) => {
    await uploadGate;
    return ["stale-upload"];
  };
  uploadEstimatePhotos();
  const newerEstimate = JSON.stringify({ projectDescription: "Different project" });
  storage.setItem("estimate_data", newerEstimate);
  releaseUpload();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.match(uploadError, /changed during upload/);
  assert.equal(storage.getItem("estimate_data"), newerEstimate);
  assert.equal(storage.getItem("estimate_photos"), waitingPhotos);
  assert.ok(!restoredPhotos.includes("stale-upload"));
  storage.clear();

  context.loadedSavedData.current = false;
  restoredPhotos = [];
  let uploadedInput: string[] | undefined;
  context.uploadBase64Photos = async (photos: string[]) => {
    uploadedInput = photos;
    return [];
  };
  storage.setItem("estimate_data", JSON.stringify({ projectDescription: "New description only", handoffPhotos: [] }));
  storage.setItem("estimate_photos", waitingPhotos);
  loadDraft();
  uploadEstimatePhotos();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(uploadedInput?.length, 0, "a photo-free estimate must not reuse older photos");
  assert.equal(restoredPhotos.length, 0);
  assert.equal(storage.getItem("estimate_photos"), waitingPhotos, "legacy photo cache remains untouched");
  storage.clear();

  let prefilled: Record<string, unknown> = {};
  const linkContext = {
    ...context,
    loadedSavedData: { current: false },
    draftBlocksEstimate: { current: false },
    setFormData: (update: (previous: object) => Record<string, unknown>) => {
      prefilled = update({});
    },
  };
  storage.setItem("estimate_data", JSON.stringify({
    projectDescription: "New kitchen",
    min: 100,
    max: 200,
    aiEstimateId: "saved-estimate-id",
    scope: ["Replace cabinets"],
    lineItems: [{ description: "Cabinet installation" }],
  }));
  compileHandler(effects[0], linkContext)();
  assert.equal(prefilled.aiEstimateId, "saved-estimate-id");
  let projectBody: Record<string, unknown> | undefined;
  const projectHandler = compileHandler(saveProject, {
    user: { id: "owner-1" },
    estimatePhotosPending: false,
    formData: { ...prefilled, city: "", province: "ON", zipCode: "" },
    photos: ["private-photo"],
    setError: () => {}, setFieldErrors: () => {}, setIsSaving: () => {},
    fetch: async (_url: string, init: RequestInit) => {
      projectBody = JSON.parse(String(init.body));
      return reply({ success: false, error: "fixture" }, 400);
    },
  });
  await projectHandler();
  assert.equal(projectBody?.aiEstimateId, "saved-estimate-id");
  assert.deepEqual(projectBody?.photos, ["private-photo"]);
  assert.deepEqual(projectBody?.estimateSummary, {
    scope: ["Replace cabinets"],
    lineItems: [{ description: "Cabinet installation" }],
  });
  const location = { href: "" };
  const redirects: Array<() => void> = [];
  storage.setItem("create_lead_draft", savedDraft);
  storage.setItem("create_lead_draft_photos", savedPhotos);
  const successfulSave = compileHandler(saveProject, {
    user: { id: "owner-1" },
    estimatePhotosPending: false,
    formData: { ...prefilled, city: "", province: "ON", zipCode: "" },
    photos: ["private-photo"],
    setError: () => {}, setFieldErrors: () => {}, setIsSaving: () => {},
    setSuccessMessage: () => {},
    fetch: async () => reply({ success: true }),
    localStorage: storage,
    setTimeout: (callback: () => void) => redirects.push(callback),
    window: { location },
  });
  await successfulSave();
  assert.equal(redirects.length, 1);
  redirects[0]?.();
  assert.equal(location.href, "/homeowner/saved-projects");
  assert.equal(storage.getItem("create_lead_draft"), null);
  assert.equal(storage.getItem("create_lead_draft_photos"), null);
  storage.clear();
  let blockedMessage = "";
  let blockedRequest = false;
  const blockedSave = compileHandler(saveProject, {
    user: { id: "owner-1" }, estimatePhotosPending: true,
    setError: (message: string) => { blockedMessage = message; },
    fetch: async () => { blockedRequest = true; },
  });
  await blockedSave();
  assert.match(blockedMessage, /photos/);
  assert.equal(blockedRequest, false);
  storage.clear();

  let owner: string | null = "owner-1";
  let legacyCreates = 0;
  let uniqueRace = false;
  let failDatabase = false;
  let raceLookups = 0;
  const rows = new Map<string, Record<string, unknown> & { id: string }>();
  const moduleConstructor = require("node:module").Module as new (
    id: string,
  ) => NodeModule;
  const mock = (specifier: string, exports: Record<string, unknown>) => {
    const filename = require.resolve(specifier);
    const module = new moduleConstructor(filename);
    module.filename = filename;
    module.loaded = true;
    module.exports = exports;
    require.cache[filename] = module;
  };
  mock("@/lib/homeowner-auth", {
    resolveHomeownerIdentity: async () =>
      owner
        ? { success: true, user: { dbUserId: owner } }
        : { success: false, status: 401, error: "Authentication required" },
  });
  mock("@/lib/prisma", {
    prisma: {
      aIEstimate: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          legacyCreates++;
          const record = { ...data, id: `legacy-${legacyCreates}`, items: [] };
          rows.set(record.id, record);
          return record;
        },
        upsert: async ({
          where,
          create,
          update,
        }: {
          where: { id: string };
          create: Record<string, unknown>;
          update: Record<string, never>;
        }) => {
          assert.deepEqual(
            update,
            {},
            "retry requests must not modify existing customer records",
          );
          if (failDatabase) throw new Error("Fixture database unavailable");
          const existing = rows.get(where.id);
          if (existing) return existing;
          const record = { ...create, id: where.id, items: [] };
          rows.set(where.id, record);
          if (uniqueRace) {
            uniqueRace = false;
            throw Object.assign(new Error("Fixture concurrent creation"), {
              code: "P2002",
            });
          }
          return record;
        },
        findUnique: async ({ where }: { where: { id: string } }) => {
          raceLookups++;
          return rows.get(where.id) ?? null;
        },
      },
    },
  });
  const route =
    require("../app/api/ai-estimates/save/route") as typeof import("../app/api/ai-estimates/save/route");
  const send = (body: Record<string, unknown>) =>
    route.POST(
      new NextRequest("https://example.test/api/ai-estimates/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  owner = null;
  assert.equal((await send(payload)).status, 401);
  assert.equal(rows.size, 0);
  owner = "owner-1";
  for (const clientRequestId of [null, 123, "invalid-request"]) {
    assert.equal((await send({ ...payload, clientRequestId })).status, 400);
  }
  assert.equal(rows.size, 0);
  const requestId = "12345678-1234-4234-8234-123456789012";
  const body = {
    ...payload,
    homeownerId: "untrusted-client-owner",
    clientRequestId: requestId,
  };
  assert.equal((await send(body)).status, 200);
  assert.equal(rows.get(requestId)?.homeownerId, "owner-1");
  assert.equal(rows.get(requestId)?.isPublic, false);
  assert.equal((await send(body)).status, 200);
  assert.equal(rows.size, 1);
  owner = "owner-2";
  const collision = await send(body);
  assert.equal(collision.status, 409);
  assert.equal("estimate" in (await collision.json()), false);
  assert.equal(rows.get(requestId)?.homeownerId, "owner-1");
  owner = "owner-1";
  uniqueRace = true;
  assert.equal(
    (
      await send({
        ...body,
        clientRequestId: "12345678-1234-4234-8234-123456789013",
      })
    ).status,
    200,
  );
  assert.equal(raceLookups, 1);
  failDatabase = true;
  assert.equal(
    (
      await send({
        ...body,
        clientRequestId: "12345678-1234-4234-8234-123456789014",
      })
    ).status,
    500,
  );
  failDatabase = false;
  assert.equal((await send(payload)).status, 200);
  assert.equal(
    legacyCreates,
    1,
    "legacy callers retain their existing create behavior",
  );

  let loseResponse = true;
  globalThis.fetch = async (_input, init) => {
    const response = await route.POST(
      new NextRequest(
        new Request("https://example.test/api/ai-estimates/save", init),
      ),
    );
    if (loseResponse) {
      loseResponse = false;
      throw new Error("Fixture response lost after commit");
    }
    return response;
  };
  const before = rows.size;
  queueEstimateForSignIn(payload);
  await assert.rejects(
    resumePendingEstimate("owner-1"),
    /remains in this browser/,
  );
  assert.equal(rows.size, before + 1);
  assert.ok(storage.getItem(key));
  await resumePendingEstimate("owner-1");
  assert.equal(
    rows.size,
    before + 1,
    "a lost response followed by retry must not create another estimate",
  );
  assert.equal(storage.getItem(key), null);
  console.log(
    "Estimate sign-in handoff, retry idempotency and existing save API tests passed",
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    globalThis.fetch = originalFetch;
    if (originalStorage)
      Object.defineProperty(globalThis, "localStorage", originalStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
