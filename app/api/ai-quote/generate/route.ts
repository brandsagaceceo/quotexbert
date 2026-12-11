import { NextRequest, NextResponse } from "next/server";
import { POST as assistantPost } from "@/app/api/ai/assistant/route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const text = await request.text();
  if (text.length > 10_000) {
    return NextResponse.json({ error: "Request is too large." }, { status: 413 });
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const data = value as Record<string, unknown>;
  const fields = [
    ["projectType", "Project type"],
    ["description", "Description"],
    ["location", "Location"],
    ["timeline", "Timeline"],
    ["budget", "Budget"],
    ["companyName", "Company"],
    ["clientName", "Client"],
    ["clientEmail", "Client email"],
    ["clientPhone", "Client phone"],
  ] as const;
  if (fields.some(([key]) => data[key] !== undefined && typeof data[key] !== "string") ||
      ["projectType", "description", "companyName"].some((key) => typeof data[key] !== "string" || !(data[key] as string).trim())) {
    return NextResponse.json({ error: "Project type, description and company name are required." }, { status: 400 });
  }
  const details = fields.flatMap(([key, label]) => {
    const field = data[key];
    return typeof field === "string" && field.trim() ? [`${label}: ${field.trim()}`] : [];
  });
  const prompt = [
    "Prepare a non-binding quote draft for contractor review using only the supplied details. Do not invent prices, terms, certifications or legal guarantees. Identify missing information.",
    ...details,
  ].join("\n");
  if (prompt.length > 1200) {
    return NextResponse.json({ error: "Project details are too long for this quote draft. Shorten them and try again." }, { status: 413 });
  }

  const assistantRequest = new NextRequest(request.url, {
    method: "POST",
    headers: request.headers,
    body: JSON.stringify({
      contractorOnly: true,
      requestId: data.requestId,
      approvedMaxCredits: data.approvedMaxCredits,
      messages: [{ role: "user", content: prompt }],
      photos: [],
    }),
  });
  const response = await assistantPost(assistantRequest);
  if (!response.ok) return response;
  const result = await response.json();
  if (typeof result.reply !== "string" || typeof result.chargedAiCredits !== "number" ||
      typeof result.remainingAiCredits !== "number") {
    return NextResponse.json({
      error: "Quote generation could not be confirmed. Check your AI credit history before retrying.",
    }, { status: 503 });
  }
  return NextResponse.json({
    success: true,
    quote: result.reply,
    followUpQuestions: result.followUpQuestions,
    chargedAiCredits: result.chargedAiCredits,
    remainingAiCredits: result.remainingAiCredits,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
