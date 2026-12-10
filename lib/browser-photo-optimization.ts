"use client";

const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const TARGET_BYTES = 500 * 1024;

export async function optimizeBrowserPhoto(
  file: File,
  options: { width: number; height: number; maxUploadBytes: number },
): Promise<File> {
  if (
    !["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(
      file.type,
    ) ||
    !file.size ||
    file.size > MAX_SOURCE_BYTES
  ) {
    throw new Error("Choose a JPEG, PNG or WebP photo up to 10 MB.");
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The photo could not be opened."));
      image.src = url;
    });
    const scale = Math.min(
      1,
      options.width / image.naturalWidth,
      options.height / image.naturalHeight,
    );
    if (!Number.isFinite(scale) || scale <= 0)
      throw new Error("The photo has invalid dimensions.");
    if (file.type === "image/webp" && file.size <= TARGET_BYTES && scale === 1)
      return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser cannot process the photo.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const encode = (quality: number) =>
      new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", quality),
      );
    let output = await encode(0.82);
    if (!output || output.type !== "image/webp") {
      if (file.size <= options.maxUploadBytes) return file;
      throw new Error(
        "This browser cannot compress the photo enough to upload it.",
      );
    }
    if (output.size > TARGET_BYTES) output = await encode(0.7);
    if (output && output.size > TARGET_BYTES) output = await encode(0.58);
    if (
      !output ||
      output.type !== "image/webp" ||
      output.size > options.maxUploadBytes
    ) {
      throw new Error("The photo could not be compressed enough to upload it.");
    }
    if (output.size >= file.size && file.size <= options.maxUploadBytes)
      return file;
    return new File([output], `${file.name.replace(/\.[^.]+$/, "")}.webp`, {
      type: "image/webp",
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
