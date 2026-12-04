import { privatePhotoPath } from "@/lib/private-photo-path";

const PENDING_ESTIMATE_KEY = "pending_save_estimate";

let inFlight: {
  homeownerId: string;
  raw: string;
  promise: Promise<boolean>;
} | null = null;

export async function uploadEstimatePhotos(
  photos: string[],
  onUploaded?: (index: number, url: string) => void,
): Promise<string[]> {
  const uploaded = [...photos];
  for (let index = 0; index < uploaded.length; index++) {
    const photo = uploaded[index];
    if (typeof photo !== "string") {
      throw new Error(`Estimate photo ${index + 1} is invalid.`);
    }
    if (privatePhotoPath(photo)) continue;
    if (!/^data:image\/(?:jpeg|png|webp);base64,/i.test(photo)) {
      throw new Error(`Estimate photo ${index + 1} is invalid.`);
    }
    const response = await fetch(photo);
    if (!response.ok) throw new Error(`Could not read estimate photo ${index + 1}.`);
    const blob = await response.blob();
    const formData = new FormData();
    formData.append("photos", new File([blob], `estimate-photo-${index + 1}.jpg`, { type: blob.type }));
    formData.append("type", "leads");
    const uploadResponse = await fetch("/api/upload", { method: "POST", body: formData });
    const result: unknown = await uploadResponse.json();
    if (!uploadResponse.ok) {
      const error = result && typeof result === "object" && "error" in result && typeof result.error === "string"
        ? result.error : `Failed to upload estimate photo ${index + 1}.`;
      throw new Error(error);
    }
    const files = result && typeof result === "object" && "files" in result ? result.files : null;
    const url = Array.isArray(files) ? files[0] : null;
    if (typeof url !== "string" || !privatePhotoPath(url)) {
      throw new Error(`The private upload for estimate photo ${index + 1} was not confirmed.`);
    }
    uploaded[index] = url;
    onUploaded?.(index, url);
  }
  return uploaded;
}

export function queueEstimateForSignIn(payload: Record<string, unknown>) {
  localStorage.setItem(
    PENDING_ESTIMATE_KEY,
    JSON.stringify({ ...payload, clientRequestId: crypto.randomUUID() }),
  );
}

export async function resumePendingEstimate(homeownerId: string): Promise<boolean> {
  let raw = localStorage.getItem(PENDING_ESTIMATE_KEY);
  if (!raw) return false;
  if (inFlight?.homeownerId === homeownerId && inFlight.raw === raw) {
    return inFlight.promise;
  }

  let pending: unknown;
  try {
    pending = JSON.parse(raw);
  } catch {
    throw new Error("Your saved estimate could not be read. It has not been removed.");
  }
  if (!pending || typeof pending !== "object" || Array.isArray(pending)) {
    throw new Error("Your saved estimate is invalid. It has not been removed.");
  }
  const requestId = "clientRequestId" in pending ? pending.clientRequestId : undefined;
  if (requestId !== undefined && typeof requestId !== "string") {
    throw new Error("Your saved estimate has an invalid save identifier. It has not been removed.");
  }
  const payload: Record<string, unknown> = { ...pending, clientRequestId: requestId ?? crypto.randomUUID() };
  const serialized = JSON.stringify(payload);
  if (serialized !== raw) {
    localStorage.setItem(PENDING_ESTIMATE_KEY, serialized);
    raw = serialized;
  }
  let savedRaw = raw;

  const promise = Promise.resolve()
    .then(async () => {
      const photoData = "handoffPhotos" in payload ? payload.handoffPhotos : undefined;
      if (photoData !== undefined &&
          (!Array.isArray(photoData) || !photoData.every((photo) => typeof photo === "string"))) {
        throw new Error("Your saved estimate photos are invalid. Your estimate remains in this browser.");
      }
      const { handoffPhotos: _handoffPhotos, ...estimatePayload } = payload;
      if (Array.isArray(photoData)) {
        const photos = await uploadEstimatePhotos(photoData, (index, url) => {
          if (localStorage.getItem(PENDING_ESTIMATE_KEY) !== savedRaw) {
            throw new Error("The waiting estimate changed during upload. Refresh before retrying.");
          }
          photoData[index] = url;
          const updatedRaw = JSON.stringify({ ...payload, handoffPhotos: photoData });
          localStorage.setItem(PENDING_ESTIMATE_KEY, updatedRaw);
          savedRaw = updatedRaw;
          if (inFlight?.promise === promise) inFlight.raw = updatedRaw;
        });
        Object.assign(estimatePayload, { images: photos, imageCount: photos.length });
      }
      const response = await fetch("/api/ai-estimates/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...estimatePayload, homeownerId }),
      }).catch(() => {
        throw new Error("The save service could not be reached. Your estimate remains in this browser. Refresh to retry.");
      });
      let result: unknown;
      try {
        result = await response.json();
      } catch {
        throw new Error("The save response could not be confirmed. Your estimate remains in this browser. Refresh to retry.");
      }
      const record = result && typeof result === "object" ? result : null;
      const estimate = record && "estimate" in record ? record.estimate : null;
      if (
        !response.ok ||
        !record ||
        !("success" in record) ||
        record.success !== true ||
        !estimate ||
        typeof estimate !== "object" ||
        !("id" in estimate) ||
        typeof estimate.id !== "string" ||
        !estimate.id
      ) {
        const reason = record && "error" in record && typeof record.error === "string"
          ? record.error
          : "The estimate save was not confirmed.";
        throw new Error(`${reason} Your estimate remains in this browser. Refresh to retry.`);
      }
      if (localStorage.getItem(PENDING_ESTIMATE_KEY) === savedRaw) {
        localStorage.removeItem(PENDING_ESTIMATE_KEY);
      }
      return true;
    })
    .finally(() => {
      if (inFlight?.promise === promise) inFlight = null;
    });
  inFlight = { homeownerId, raw: savedRaw, promise };
  return promise;
}
