"use client";

import { useState, type FormEvent } from "react";
import { optimizeBrowserPhoto } from "@/lib/browser-photo-optimization";

type ImageItem = { id: string; kind: string; reviewStatus: string };

export default function MarketingInquiryImages({
  inquiryId,
  initialImages,
  canUpload,
}: {
  inquiryId: string;
  initialImages: ImageItem[];
  canUpload: boolean;
}) {
  const [images, setImages] = useState(initialImages);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const file = values.get("file");
    if (!(file instanceof File) || !file.size) {
      setError("Choose an image.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const optimized = await optimizeBrowserPhoto(file, {
        width: 1600,
        height: 2200,
        maxUploadBytes: 4 * 1024 * 1024,
      });
      values.set("file", optimized);
      values.set(
        "rightsConfirmed",
        values.get("rightsConfirmed") === "on" ? "true" : "false",
      );
      const response = await fetch(
        `/api/marketing/inquiries/${encodeURIComponent(inquiryId)}/images`,
        { method: "POST", body: values },
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Unable to upload the image.");
      setImages((current) => [...current, result.image]);
      form.reset();
    } catch (reason) {
      console.error("[MARKETING] Image upload failed", reason);
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to upload the image.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove(image: ImageItem) {
    if (!window.confirm("Remove this private image from the inquiry?")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/marketing/inquiries/${encodeURIComponent(inquiryId)}/images/${encodeURIComponent(image.id)}`,
        { method: "DELETE" },
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Unable to remove the image.");
      setImages((current) => current.filter((item) => item.id !== image.id));
    } catch (reason) {
      console.error("[MARKETING] Image removal failed", reason);
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to remove the image.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border-t border-slate-200 pt-3">
      <p className="font-semibold">
        Private images for review ({images.length}/6)
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {images.map((image) => (
          <div key={image.id} className="flex items-center gap-2">
            <a
              href={`/api/marketing/inquiries/${encodeURIComponent(inquiryId)}/images/${encodeURIComponent(image.id)}`}
              target="_blank"
              rel="noopener"
              className="font-semibold text-brand underline"
            >
              {image.kind} image ({image.reviewStatus})
            </a>
            <button
              type="button"
              disabled={busy}
              onClick={() => void remove(image)}
              className="text-red-700 underline disabled:opacity-50"
              aria-label={`Remove ${image.kind} image`}
            >
              Remove
            </button>
          </div>
        ))}
      </div>
      {canUpload && images.length < 6 && (
        <form onSubmit={upload} className="mt-3 grid gap-2">
          <label>
            Image type{" "}
            <select name="kind" className="rounded border border-slate-300 p-1">
              <option value="logo">Company logo</option>
              <option value="creative">Promotional photo</option>
            </select>
          </label>
          <label>
            Image{" "}
            <input
              name="file"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              required
            />
          </label>
          <label className="flex items-start gap-2">
            <input name="rightsConfirmed" type="checkbox" required /> I have
            permission for QuoteXbert to review and display this image.
          </label>
          <button
            disabled={busy}
            className="rounded-full border border-brand px-3 py-2 font-semibold text-brand disabled:opacity-50"
          >
            {busy ? "Uploading…" : "Upload image for review"}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-2 text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
