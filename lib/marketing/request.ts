import { NextResponse } from "next/server";

export async function readMarketingForm(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return {
      error: NextResponse.json(
        { error: "Invalid request origin." },
        { status: 403 },
      ),
    };
  }
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data;")) {
    return {
      error: NextResponse.json(
        { error: "An image form is required." },
        { status: 415 },
      ),
    };
  }
  const reader = request.body?.getReader();
  if (!reader)
    return {
      error: NextResponse.json(
        { error: "Request body is required." },
        { status: 400 },
      ),
    };
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 4 * 1024 * 1024 + 65536) {
        await reader.cancel();
        return {
          error: NextResponse.json(
            { error: "Request is too large." },
            { status: 413 },
          ),
        };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const buffered = new Request(request.url, {
      method: "POST",
      headers: { "content-type": contentType },
      body: bytes,
    });
    return { value: await buffered.formData() };
  } catch (error) {
    console.error("[MARKETING] Invalid image request", error);
    return {
      error: NextResponse.json(
        { error: "Invalid image form." },
        { status: 400 },
      ),
    };
  } finally {
    reader.releaseLock();
  }
}

export async function readMarketingJson(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return {
      error: NextResponse.json(
        { error: "Invalid request origin." },
        { status: 403 },
      ),
    };
  }
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  ) {
    return {
      error: NextResponse.json({ error: "JSON is required." }, { status: 415 }),
    };
  }
  const reader = request.body?.getReader();
  if (!reader)
    return {
      error: NextResponse.json(
        { error: "Request body is required." },
        { status: 400 },
      ),
    };
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 16384) {
        await reader.cancel();
        return {
          error: NextResponse.json(
            { error: "Request is too large." },
            { status: 413 },
          ),
        };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { value: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
  } catch (error) {
    console.error("[MARKETING] Invalid inquiry request", error);
    return {
      error: NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 },
      ),
    };
  } finally {
    reader.releaseLock();
  }
}
