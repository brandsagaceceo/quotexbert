import sharp from "sharp";

const MAX_PIXELS = 40_000_000;
const TARGET_BYTES = 500 * 1024;
const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp"]);

export async function validatePhoto(
  input: Buffer,
  maxBytes: number,
  declaredType?: string,
) {
  if (!input.length || input.length > maxBytes)
    throw new Error("IMAGE_SIZE_INVALID");
  const image = sharp(input, { failOn: "error", limitInputPixels: MAX_PIXELS });
  const metadata = await image.metadata();
  if (
    !metadata.width ||
    !metadata.height ||
    metadata.width * metadata.height > MAX_PIXELS ||
    !ALLOWED_FORMATS.has(metadata.format || "") ||
    (metadata.pages !== undefined && metadata.pages > 1) ||
    (declaredType !== undefined &&
      metadata.format !==
        (declaredType === "image/jpg"
          ? "jpeg"
          : declaredType.replace(/^image\//, "")))
  )
    throw new Error("IMAGE_FORMAT_INVALID");
  return metadata;
}

export async function validateOriginalPhoto(
  input: Buffer,
  maxBytes: number,
  declaredType: string,
) {
  await validatePhoto(input, maxBytes, declaredType);
  await sharp(input, { failOn: "error", limitInputPixels: MAX_PIXELS }).stats();
}

export async function optimizeLosslessLogo(
  input: Buffer,
  maxBytes: number,
  declaredType: string,
): Promise<{ buffer: Buffer; contentType: string }> {
  const metadata = await validatePhoto(input, maxBytes, declaredType);
  const image = sharp(input, { failOn: "error", limitInputPixels: MAX_PIXELS });
  if (
    metadata.depth !== "uchar" ||
    metadata.space !== "srgb" ||
    metadata.exif ||
    metadata.icc ||
    metadata.xmp ||
    metadata.iptc
  ) {
    await image.stats();
    return { buffer: input, contentType: declaredType };
  }
  const optimized = await image.webp({ lossless: true, effort: 4 }).toBuffer();
  return optimized.length < input.length
    ? { buffer: optimized, contentType: "image/webp" }
    : { buffer: input, contentType: declaredType };
}

export async function optimizeDisplayPhoto(
  input: Buffer,
  options: {
    maxBytes: number;
    width: number;
    height: number;
    declaredType?: string;
  },
): Promise<Buffer> {
  const metadata = await validatePhoto(
    input,
    options.maxBytes,
    options.declaredType,
  );
  if (
    metadata.format === "webp" &&
    input.length <= TARGET_BYTES &&
    metadata.width !== undefined &&
    metadata.width <= options.width &&
    metadata.height !== undefined &&
    metadata.height <= options.height &&
    !metadata.exif &&
    !metadata.icc &&
    !metadata.xmp &&
    !metadata.iptc
  ) {
    await sharp(input, {
      failOn: "error",
      limitInputPixels: MAX_PIXELS,
    }).stats();
    return input;
  }

  const image = sharp(input, { failOn: "error", limitInputPixels: MAX_PIXELS })
    .rotate()
    .resize({
      width: options.width,
      height: options.height,
      fit: "inside",
      withoutEnlargement: true,
    });
  let result = await image.clone().webp({ quality: 82, effort: 4 }).toBuffer();
  if (result.length > TARGET_BYTES) {
    result = await image.clone().webp({ quality: 70, effort: 4 }).toBuffer();
  }
  if (result.length > TARGET_BYTES) {
    result = await image.clone().webp({ quality: 58, effort: 4 }).toBuffer();
  }
  return result;
}
