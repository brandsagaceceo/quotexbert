import { NextRequest, NextResponse } from "next/server";
import { getOpenAIClient, OPENAI_MODELS } from "@/lib/openai-client";
import { isQuoteXbertAiEnabled } from "@/lib/ai-assistant";
import { reserveGlobalAiRequest } from "@/lib/ai-usage-budget";
import { resolveHomeownerIdentity } from "@/lib/homeowner-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (process.env.LEGACY_HOMEOWNER_AI_ESTIMATOR_ENABLED !== "true" || !isQuoteXbertAiEnabled()) {
    return NextResponse.json({ error: "This older homeowner estimator is not enabled." }, { status: 503 });
  }
  const identity = await resolveHomeownerIdentity();
  if (!identity.success) {
    return NextResponse.json({ error: identity.error }, { status: identity.status });
  }
  try {
    const openai = getOpenAIClient();
    if (!openai) {
      return NextResponse.json(
        { error: "AI quote service is not configured." },
        { status: 503 }
      );
    }
    const text = await req.text();
    if (text.length > 10_000) {
      return NextResponse.json({ error: "Request is too large." }, { status: 413 });
    }
    let body: unknown;
    try { body = JSON.parse(text); } catch {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }
    const { jobDescription, category, city } = body as Record<string, unknown>;
    const images = (body as Record<string, unknown>).images ?? [];
    if (typeof jobDescription !== "string" || !jobDescription.trim() || jobDescription.length > 4000 ||
        typeof category !== "string" || !category.trim() || category.length > 100 ||
        typeof city !== "string" || !city.trim() || city.length > 100 ||
        !Array.isArray(images) || images.length > 5 ||
        images.some((image) => typeof image !== "string" || image.length > 255)) {
      return NextResponse.json({ error: "Invalid project details." }, { status: 400 });
    }
    if (!(await reserveGlobalAiRequest("homeowner_estimator"))) {
      return NextResponse.json({ error: "AI usage budget is unavailable or exhausted." }, { status: 429 });
    }

    // Build a detailed prompt for AI quote estimation
    const prompt = `You are an expert contractor estimator in Toronto, Ontario, Canada. Analyze this home renovation job and provide a detailed cost breakdown.

Job Details:
- Category: ${category}
- Location: ${city}, Ontario
- Description: ${jobDescription}
${images && images.length > 0 ? `- Number of photos provided: ${images.length}` : ''}

Please provide:
1. Total estimated cost range (low and high) in CAD
2. Detailed breakdown by:
   - Materials cost
   - Labor cost
   - Permits (if applicable for Toronto/Ontario)
   - Disposal/cleanup
   - Miscellaneous/contingency
3. Timeline estimate (in days/weeks)
4. Key considerations specific to Toronto/GTA (permits, weather, etc.)
5. Risk factors that might affect the quote
6. Recommended contractor specialties needed

Format your response as JSON with this structure:
{
  "estimatedCostLow": number,
  "estimatedCostHigh": number,
  "breakdown": {
    "materials": number,
    "labor": number,
    "permits": number,
    "disposal": number,
    "contingency": number
  },
  "timeline": {
    "min": number,
    "max": number,
    "unit": "days" or "weeks"
  },
  "considerations": [string],
  "riskFactors": [string],
  "recommendedSpecialties": [string],
  "confidence": "low" | "medium" | "high"
}`;

    const completion = await openai.chat.completions.create({
      model: OPENAI_MODELS.quickEstimator,
      messages: [
        {
          role: "system",
          content: "You are an expert construction estimator in Toronto, Canada. Provide accurate, detailed cost estimates based on 2025 Toronto/GTA market rates. Always respond with valid JSON only."
        },
        {
          role: "user",
          content: prompt
        }
      ],
      temperature: 0.7,
      max_tokens: 2000,
      store: false,
      response_format: { type: "json_object" }
    }, { timeout: 30_000, maxRetries: 0 });

    const result = completion.choices[0]?.message?.content;
    if (!result) {
      throw new Error("No response from AI");
    }

    const aiQuote = JSON.parse(result);

    return NextResponse.json({
      success: true,
      quote: aiQuote,
      disclaimer: "This is an AI-generated estimate based on typical Toronto/GTA market rates. Actual costs may vary. Get professional quotes for accuracy."
    });

  } catch (error) {
    console.error("[HOMEOWNER AI ESTIMATOR] Request failed", {
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json(
      { 
        error: "Failed to generate AI quote."
      },
      { status: 500 }
    );
  }
}
