import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { logEventServer } from "@/lib/analytics";
import { emitQuoteSignal } from "@/lib/quote-signals";
import { prisma } from "@/lib/prisma";
import {
  hasInvalidMarketplaceTestConfiguration,
  isMarketplaceTestHomeowner,
} from "@/lib/marketplace-test-isolation";
import { getOpenAIClient, OPENAI_MODELS } from "@/lib/openai-client";
import {
  generateAstraEstimate,
  generateEstimateWithAstraFallback,
  normalizeEstimateTotals,
} from "@/lib/astra-estimate";

// Tell Vercel this function can run for up to 60 seconds (GPT-4o + vision is slow)
export const maxDuration = 60;

const openai = getOpenAIClient();

interface EstimateRequest {
  description?: string;
  photos?: string[]; // base64 encoded images
  projectType: string;
  postalCode?: string;
  userId?: string;
}

function getSanitizedErrorDetails(error: unknown) {
  if (!(error instanceof Error)) {
    return { errorType: "UnknownError" };
  }

  const errorType = /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
  const candidate = error as Error & {
    status?: unknown;
    statusCode?: unknown;
  };
  const statusCode = candidate.status ?? candidate.statusCode;

  return {
    errorType,
    ...(typeof statusCode === "number" &&
    Number.isInteger(statusCode) &&
    statusCode >= 100 &&
    statusCode <= 599
      ? { status: statusCode }
      : {}),
  };
}

// AI estimate using real OpenAI API with multimodal support
export async function POST(req: NextRequest) {
  let description: string | undefined;
  let photos: string[] | undefined;
  let projectType: string = '';
  let postalCode: string | undefined;
  let userId: string | undefined;
  let clerkUserId: string | null = null;
  let authenticatedDbUserId: string | null = null;

  try {
    let body: EstimateRequest;
    try {
      body = await req.json();
    } catch (parseErr) {
      console.error("[ESTIMATE] JSON parse failed", getSanitizedErrorDetails(parseErr));
      return NextResponse.json({
        success: true,
        ...buildStaticFallbackEstimateResponse("Payload too large or malformed"),
        warning: "Estimate based on typical pricing (photo upload too large — please use smaller images)",
      });
    }
    console.log("📩 ESTIMATE REQUEST", {
      photoCount: body.photos?.length ?? 0,
      hasDescription: !!(body.description?.trim()),
    });

    description = body.description;
    photos = body.photos;
    projectType = body.projectType;
    postalCode = body.postalCode;
    userId = body.userId;

    if (process.env.NODE_ENV === 'development') {
      console.debug('[ESTIMATE][request]', {
        photoCount: photos?.length ?? 0,
        hasDescription: !!description?.trim(),
      });
    }

    // Validation — require projectType; require at least description OR photos
    if (!projectType?.trim()) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 },
      );
    }

    if ((!description || description.trim().length < 1) && (!photos || photos.length === 0)) {
      return NextResponse.json(
        { error: "Please provide either a description or upload photos" },
        { status: 400 },
      );
    }

    // Validate photo count and size
    if (photos && photos.length > 5) {
      return NextResponse.json(
        { error: "Maximum 5 photos allowed" },
        { status: 400 },
      );
    }

    clerkUserId = (await auth()).userId;
    if (clerkUserId && hasInvalidMarketplaceTestConfiguration()) {
      return NextResponse.json(
        { error: "Marketplace test isolation is misconfigured. AI estimation is temporarily unavailable." },
        { status: 503 },
      );
    }
    if (clerkUserId) {
      const dbUser = await prisma.user.findFirst({
        where: { OR: [{ clerkUserId }, { id: clerkUserId }] },
        select: { id: true },
      });
      authenticatedDbUserId = dbUser?.id ?? null;
      if (
        authenticatedDbUserId &&
        isMarketplaceTestHomeowner(authenticatedDbUserId)
      ) {
        return NextResponse.json(
          { error: "AI estimates are disabled for the isolated marketplace test account. Use an existing saved estimate." },
          { status: 403 },
        );
      }
    }

    // Check if OpenAI API key is configured
    if (!openai) {
      console.warn("OpenAI API key not configured, using fallback");
      return NextResponse.json({
        success: true,
        ...buildFallbackEstimateResponse(
          description?.toLowerCase() || projectType.toLowerCase(),
          "OpenAI API key is not configured",
        ),
      });
    }

    // Astra is opt-in; the established GPT-4o estimator remains the default and fallback.
    const estimateInput = {
      description: description || "",
      photos: photos || [],
      projectType,
      postalCode: postalCode || "",
    };
    const estimate = await generateEstimateWithAstraFallback({
      enabled: process.env.ASTRA_ESTIMATOR_ENABLED === "true",
      generateAstra: async () =>
        normalizeEstimateTotals(
          await generateAstraEstimate(estimateInput, (request, options) =>
            openai.responses.create(request, options),
          ),
        ),
      generateExisting: () =>
        generateAIEstimateMultimodal(estimateInput),
      generateAstraFallback: () =>
        generateAIEstimateMultimodal(estimateInput, 1),
      onAstraError: (error) => {
        console.error("[ESTIMATE] Astra failed; using the existing estimator", {
          ...getSanitizedErrorDetails(error),
        });
      },
    }).catch((err) => {
      console.error(
        "[ESTIMATE] OpenAI estimate generation failed",
        getSanitizedErrorDetails(err),
      );
      throw err;
    });

    // Save the estimate to the homeowner's profile.
    // IMPORTANT: resolve the DB user server-side via Clerk auth — never trust a userId from the client
    // body, as the client may send a Clerk ID (user_xxx) instead of the database User.id (cuid).
    let estimateProfileWarning: string | undefined;
    try {
      if (clerkUserId) {
        if (authenticatedDbUserId) {
          // Dedup: skip if an identical estimate was saved in the last 60 s (prevents double-save on retry)
          const recentDuplicate = await prisma.aIEstimate.findFirst({
            where: {
              homeownerId: authenticatedDbUserId,
              minCost: estimate.totals.total_low,
              maxCost: estimate.totals.total_high,
              createdAt: { gte: new Date(Date.now() - 60_000) },
            },
            select: { id: true },
          });

          if (recentDuplicate) {
            console.log("⚠️ Skipping duplicate estimate save.");
          } else {
            await prisma.aIEstimate.create({
              data: {
                homeownerId: authenticatedDbUserId,
                description: description || "AI-generated estimate",
                minCost: estimate.totals.total_low,
                maxCost: estimate.totals.total_high,
                confidence: estimate.confidence,
                aiPowered: true,
                enhancedDescription: estimate.summary,
                factors: JSON.stringify(estimate.assumptions),
                reasoning: JSON.stringify(estimate.questions_to_confirm),
                status: "saved",
                isPublic: false,
                imageCount: photos?.length || 0,
                hasVoice: false,
                items: {
                  create: estimate.line_items.map((item) => ({
                    category: item.name,
                    description: item.notes || "",
                    minCost: item.material_cost,
                    maxCost: item.material_cost + item.labor_cost,
                    quantity: item.qty,
                    unit: item.unit,
                    selected: true,
                  })),
                },
              },
            });
            console.log("✅ Estimate saved.");
          }
        } else {
          console.warn("⚠️ Clerk user found but no DB user record — estimate not saved.");
          estimateProfileWarning = "Your estimate was created, but we couldn't save it to your profile. Please try again.";
        }
      }
    } catch (dbError) {
      // Keep database details server-side and sanitized.
      console.error(
        "[ESTIMATE] Failed to auto-save estimate to DB",
        getSanitizedErrorDetails(dbError),
      );
      estimateProfileWarning = "Your estimate was created, but we couldn't save it to your profile. Please try again.";
    }

    // Log analytics event
    await logEventServer(
      userId || "anonymous",
      "estimate_created",
      {
        projectType,
        hasDescription: !!description,
        photoCount: photos?.length || 0,
        postalCode: postalCode || "not_provided",
        estimateTotal: estimate.totals.total_low,
        confidence: estimate.confidence,
        aiPowered: true,
      }
    ).catch((err) => {
      console.error(
        "[ESTIMATE] Analytics logging failed",
        getSanitizedErrorDetails(err),
      );
    });

    // Phase 6: structured learning signal
    void emitQuoteSignal({
      event: 'ai_estimate_shown',
      category: projectType,
      ...(postalCode ? { city: postalCode } : {}),
      aiEstimateLow: estimate.totals?.total_low,
      aiEstimateHigh: estimate.totals?.total_high,
      createdByRole: 'system',
    }).catch((err) => {
      console.error(
        "[ESTIMATE] Quote signal emission failed",
        getSanitizedErrorDetails(err),
      );
    });

    return NextResponse.json({
      success: true,
      ...estimate,
      ...(estimateProfileWarning ? { profileSaveWarning: estimateProfileWarning } : {}),
    });
  } catch (error: unknown) {
    console.error("[ESTIMATE] Request failed", getSanitizedErrorDetails(error));
    
    // Dev logging for diagnosing estimate failures
    if (process.env.NODE_ENV === 'development') {
      console.debug('[ESTIMATE][error]', {
        ...getSanitizedErrorDetails(error),
      });
    }

    // Fallback to basic estimate if any service fails. Keep 200 so user never hits a dead-end.
    try {
      const errorType = getSanitizedErrorDetails(error).errorType;
      return NextResponse.json({
        success: true,
        ...buildFallbackEstimateResponse(
          description?.toLowerCase() || projectType.toLowerCase() || "home repair",
          errorType,
        ),
        warning: "Estimate generation failed. Returned fallback estimate.",
      });
    } catch (fallbackError: any) {
      console.error(
        "[ESTIMATE] Fallback estimate generation failed",
        getSanitizedErrorDetails(fallbackError),
      );
      return NextResponse.json(
        {
          success: true,
          ...buildStaticFallbackEstimateResponse(
            getSanitizedErrorDetails(error).errorType,
          ),
          warning: "Estimate generation failed. Returned static fallback estimate.",
        },
        { status: 200 },
      );
    }
  }
}

async function generateAIEstimateMultimodal(
  params: {
    description: string;
    photos: string[];
    projectType: string;
    postalCode: string;
  },
  attemptLimit = 2,
): Promise<{
  summary: string;
  scope: string[];
  assumptions: string[];
  line_items: Array<{
    name: string;
    qty: number;
    unit: string;
    material_cost: number;
    labor_cost: number;
    notes?: string;
  }>;
  totals: {
    materials: number;
    labor: number;
    permit_or_fees: number;
    overhead_profit: number;
    subtotal: number;
    tax_estimate: number;
    total_low: number;
    total_high: number;
  };
  timeline: {
    duration_days_low: number;
    duration_days_high: number;
  };
  confidence: number;
  questions_to_confirm: string[];
  next_steps: string[];
}> {
  const { description, photos, projectType, postalCode } = params;

  // Build the prompt for detailed contractor-style estimate
  const systemPrompt = `You are an expert contractor and cost estimator specializing in the Greater Toronto Area (GTA) and Southern Ontario. You provide detailed, contractor-style estimates with line items, accurate CAD pricing based on current 2026 Toronto/GTA market rates, and realistic timelines.

ACCURACY RULES — FOLLOW STRICTLY:
- Read EVERY photo carefully. Identify materials, finishes, dimensions, condition, and scope from what is visible.
- Do NOT invent scope items that are not evident from the photos or description.
- If the description contradicts the photos, trust the photos for physical/size details.
- Your line_item quantities must be derived from what is actually visible or described (e.g. count tiles, measure visible wall areas, note existing fixtures).
- If information is insufficient to price accurately, set confidence below 0.6 and ask specific questions.

IMPORTANT PRICING CONTEXT:
- All prices must be in CAD (Canadian Dollars)
- Use current 2026 GTA/Toronto labor rates: $65-95/hour for skilled trades
- Include Ontario HST (13%) in tax calculations
- Factor in typical GTA material costs (10-15% higher than US pricing)
- Consider permit requirements for Toronto/Ontario
- Account for GTA-specific challenges (old homes, narrow lots, winter conditions)

RESPONSE FORMAT:
You must respond with ONLY a valid JSON object (no markdown, no explanations outside JSON) with this exact structure:
{
  "summary": "Brief 2-3 sentence overview of the project",
  "scope": ["Detailed scope item 1", "Detailed scope item 2", ...],
  "assumptions": ["Assumption 1", "Assumption 2", ...],
  "line_items": [
    {
      "name": "Item name",
      "qty": number,
      "unit": "sq ft | linear ft | each | etc",
      "material_cost": number,
      "labor_cost": number,
      "notes": "Optional notes about this line item"
    }
  ],
  "totals": {
    "materials": number,
    "labor": number,
    "permit_or_fees": number,
    "overhead_profit": number,
    "subtotal": number,
    "tax_estimate": number,
    "total_low": number,
    "total_high": number
  },
  "timeline": {
    "duration_days_low": number,
    "duration_days_high": number
  },
  "confidence": number between 0-1,
  "questions_to_confirm": ["Question 1?", "Question 2?", ...],
  "next_steps": ["Step 1", "Step 2", ...]
}

ESTIMATION GUIDELINES:
- Be realistic and conservative with pricing
- Break down costs into granular line items (materials + labor separately)
- Include permit costs when applicable (Toronto building permits typically $500-2000)
- Add 15-20% overhead and profit for contractor
- If photos are unclear or information is limited, reduce confidence score and add specific questions
- Provide 5-10 line items minimum for substantial projects
- Timeline should account for permits, inspections, material delivery
- Always provide actionable next steps`;

  // Build content array with text and images
  const contentParts: Array<{ type: string; text?: string; image_url?: { url: string } }> = [];

  // Add description if provided
  const photoNote = photos.length > 0
    ? `\n${photos.length} photo${photos.length !== 1 ? 's' : ''} provided — analyze each carefully for materials, condition, scope, and dimensions.`
    : '';
  if (description && description.trim()) {
    contentParts.push({
      type: "text",
      text: `Project Type: ${projectType}\n${postalCode ? `Location: ${postalCode} (GTA/Ontario)\n` : ''}Project Description: ${description}${photoNote}`,
    });
  } else {
    contentParts.push({
      type: "text",
      text: `Project Type: ${projectType}\n${postalCode ? `Location: ${postalCode} (GTA/Ontario)\n` : ''}Please analyze the provided photos and provide a detailed estimate.${photoNote}`,
    });
  }

  // Add photos if provided
  for (const photo of photos) {
    contentParts.push({
      type: "image_url",
      image_url: {
        url: photo, // base64 data URL
      },
    });
  }

  // Make API call with retry logic
  let attempt = 0;
  const maxAttempts = attemptLimit;
  let lastError: Error | null = null;

  if (!openai) {
    throw new Error("OpenAI service is not available");
  }

  while (attempt < maxAttempts) {
    try {
      const completion = await openai.chat.completions.create({
        model: OPENAI_MODELS.quickEstimator,
        messages: [
          {
            role: "system",
            content: systemPrompt,
          },
          {
            role: "user",
            content: contentParts as any,
          },
        ],
        temperature: 0.4, // lower temperature → more consistent, realistic estimates
        max_tokens: 2500,
        response_format: { type: "json_object" },
      }, { timeout: 25_000 }).catch((err) => {
        console.error(
          "[ESTIMATE] OpenAI chat completion failed",
          getSanitizedErrorDetails(err),
        );
        throw err;
      });

      const response = completion.choices[0]?.message?.content?.trim();
      
      if (!response) {
        throw new Error("No response from OpenAI");
      }

      // Parse and validate the JSON response
      const estimate = JSON.parse(response);

      // Validate structure
      if (!estimate.summary || !estimate.totals || !estimate.line_items) {
        throw new Error("Invalid estimate format from AI");
      }

      return normalizeEstimateTotals(estimate);
    } catch (error) {
      lastError = error as Error;
      attempt++;
      console.error(
        `[ESTIMATE] OpenAI attempt ${attempt} failed`,
        getSanitizedErrorDetails(error),
      );
      
      if (attempt >= maxAttempts) {
        throw lastError;
      }
      
      // Wait before retry
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }

  throw lastError || new Error("Failed to generate estimate");
}

async function generateAIEstimate(description: string): Promise<{
  min: number;
  max: number;
  description: string;
}> {
  const prompt = `You are an expert contractor providing cost estimates for home improvement projects. 
Based on the following project description, provide a realistic cost estimate range in USD.

Project Description: "${description}"

Respond with ONLY a JSON object in this exact format:
{
  "min": <minimum cost as number>,
  "max": <maximum cost as number>,
  "description": "<brief explanation of what's included in the estimate, 1-2 sentences>"
}

Consider:
- Labor costs for skilled contractors
- Material costs at mid-range quality
- Regional average pricing (US nationwide average)
- Typical project complexity
- Industry standard pricing

Be realistic and conservative. Return ONLY the JSON, no other text.`;

  if (!openai) {
    throw new Error("OpenAI service is not available");
  }

  const completion = await openai.chat.completions.create({
    model: OPENAI_MODELS.costEffective,
    messages: [
      {
        role: "system",
        content: "You are a professional contractor cost estimator. Always respond with valid JSON only."
      },
      {
        role: "user",
        content: prompt
      }
    ],
    temperature: 0.7,
    max_tokens: 300,
  });

  const response = completion.choices[0]?.message?.content?.trim();
  
  if (!response) {
    throw new Error("No response from OpenAI");
  }

  // Parse the JSON response
  const estimate = JSON.parse(response);

  // Validate the response structure
  if (typeof estimate.min !== 'number' || typeof estimate.max !== 'number' || !estimate.description) {
    throw new Error("Invalid estimate format from AI");
  }

  return {
    min: Math.round(estimate.min),
    max: Math.round(estimate.max),
    description: estimate.description
  };
}

function buildFallbackEstimateResponse(input: string, details: string) {
  const fallbackEstimate = generateFallbackEstimate(input || "home repair");
  const low = Math.round(fallbackEstimate.min);
  const high = Math.round(fallbackEstimate.max);

  return {
    summary: fallbackEstimate.description,
    scope: ["General scope based on provided project details"],
    assumptions: ["Final pricing depends on site visit and contractor quote"],
    line_items: [
      {
        name: "General project allowance",
        qty: 1,
        unit: "each",
        material_cost: Math.round(low * 0.45),
        labor_cost: Math.round(low * 0.55),
        notes: "Fallback estimate due to temporary service issue",
      },
    ],
    totals: {
      materials: Math.round(low * 0.45),
      labor: Math.round(low * 0.55),
      permit_or_fees: 0,
      overhead_profit: Math.round(low * 0.15),
      subtotal: low,
      tax_estimate: 0,
      total_low: low,
      total_high: high,
    },
    timeline: {
      duration_days_low: 2,
      duration_days_high: 7,
    },
    confidence: 0.35,
    questions_to_confirm: [
      "Can you share measurements and preferred materials for a refined quote?",
    ],
    next_steps: [
      "Upload clear photos and project dimensions for a more accurate estimate",
    ],
    estimate: {
      low,
      high,
      note: "Rough estimate (fallback)",
    },
    details,
  };
}

function buildStaticFallbackEstimateResponse(details: string) {
  return {
    summary: "Rough estimate based on standard home repair pricing.",
    scope: ["General home repair"],
    assumptions: ["This is a backup estimate with limited project detail"],
    line_items: [
      {
        name: "General project allowance",
        qty: 1,
        unit: "each",
        material_cost: 225,
        labor_cost: 275,
        notes: "Static fallback estimate",
      },
    ],
    totals: {
      materials: 225,
      labor: 275,
      permit_or_fees: 0,
      overhead_profit: 75,
      subtotal: 500,
      tax_estimate: 0,
      total_low: 500,
      total_high: 1500,
    },
    timeline: {
      duration_days_low: 2,
      duration_days_high: 7,
    },
    confidence: 0.25,
    questions_to_confirm: ["Please provide project details for a refined quote"],
    next_steps: ["Retry estimate generation or request contractor follow-up"],
    estimate: {
      low: 500,
      high: 1500,
      note: "Rough estimate (fallback)",
    },
    details,
  };
}

// Fallback keyword-based estimate for when OpenAI is unavailable
function generateFallbackEstimate(description: string): {
  min: number;
  max: number;
  description: string;
}

function generateFallbackEstimate(description: string): {
  min: number;
  max: number;
  description: string;
} {
  // Kitchen projects
  if (description.includes("kitchen")) {
    if (description.includes("renovation") || description.includes("remodel")) {
      return {
        min: 15000,
        max: 45000,
        description:
          "Kitchen renovation costs vary widely based on size, materials, and appliances. This estimate includes basic to mid-range finishes.",
      };
    }
    if (description.includes("cabinet")) {
      return {
        min: 3000,
        max: 12000,
        description:
          "Cabinet replacement or refacing costs depend on size, material, and hardware choices.",
      };
    }
    if (description.includes("faucet")) {
      return {
        min: 150,
        max: 500,
        description:
          "Faucet replacement including basic installation. Higher-end faucets may cost more.",
      };
    }
  }

  // Bathroom projects
  if (description.includes("bathroom")) {
    if (description.includes("renovation") || description.includes("remodel")) {
      return {
        min: 8000,
        max: 25000,
        description:
          "Bathroom renovation including fixtures, tiling, and basic electrical/plumbing work.",
      };
    }
  }

  // Painting
  if (description.includes("paint")) {
    const roomCount = extractRoomCount(description);
    const baseMin = 300;
    const baseMax = 800;
    return {
      min: baseMin * roomCount,
      max: baseMax * roomCount,
      description: `Interior painting for ${roomCount} room${roomCount > 1 ? "s" : ""} including primer, paint, and basic prep work.`,
    };
  }

  // Flooring
  if (
    description.includes("floor") ||
    description.includes("laminate") ||
    description.includes("hardwood") ||
    description.includes("tile")
  ) {
    const sqft = extractSquareFootage(description) || 500;
    const pricePerSqft = description.includes("hardwood")
      ? { min: 8, max: 15 }
      : { min: 3, max: 8 };
    return {
      min: Math.round(sqft * pricePerSqft.min),
      max: Math.round(sqft * pricePerSqft.max),
      description: `Flooring installation for approximately ${sqft} sq ft including materials and labor.`,
    };
  }

  // Roofing
  if (description.includes("roof")) {
    return {
      min: 8000,
      max: 20000,
      description:
        "Roof replacement or major repair for typical residential home. Price varies with materials and size.",
    };
  }

  // Electrical
  if (
    description.includes("electrical") ||
    description.includes("wiring") ||
    description.includes("outlet")
  ) {
    return {
      min: 200,
      max: 800,
      description:
        "Basic electrical work including outlet installation or minor wiring. Complex projects may cost more.",
    };
  }

  // Plumbing
  if (
    description.includes("plumbing") ||
    description.includes("pipe") ||
    description.includes("drain")
  ) {
    return {
      min: 250,
      max: 1200,
      description:
        "Plumbing repair or installation including basic fixtures and labor.",
    };
  }

  // HVAC
  if (
    description.includes("hvac") ||
    description.includes("furnace") ||
    description.includes("air condition")
  ) {
    return {
      min: 3000,
      max: 8000,
      description:
        "HVAC system installation or major repair including unit and basic installation.",
    };
  }

  // Default estimate for unrecognized projects
  return {
    min: 500,
    max: 2000,
    description:
      "General home repair estimate. Final cost will depend on specific project requirements and materials.",
  };
}

function extractRoomCount(description: string): number {
  const matches = description.match(/(\d+)\s*(room|bedroom|bed)/i);
  return matches ? parseInt(matches[1]!) : 1;
}

function extractSquareFootage(description: string): number | null {
  const matches =
    description.match(/(\d+)\s*(sq|square)\s*(ft|foot|feet)/i) ||
    description.match(/(\d+)\s*(sq\s*ft)/i);
  return matches ? parseInt(matches[1]!) : null;
}
