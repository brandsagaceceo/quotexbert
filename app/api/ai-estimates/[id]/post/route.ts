import { NextRequest, NextResponse } from "next/server";
import { NotificationService } from "@/lib/notifications";
import { normalizeEstimatePricing } from "@/lib/estimate-pricing";
import { postalCodeToCity } from "@/lib/postal-to-city";
import { normalizeCategory } from "@/lib/categories";
import { prisma } from "@/lib/prisma";
import { resolveHomeownerIdentity } from "@/lib/homeowner-auth";
import { CANADIAN_POSTAL_CODE_REGEX } from "@/lib/validation/schemas";
import {
  deleteUnreferencedPrivatePhotos,
  privatePhotosBelongTo,
} from "@/lib/private-photo-records";
import {
  hasInvalidMarketplaceTestConfiguration,
  isMarketplaceTestHomeowner,
  marketplaceTestJobTitle,
} from "@/lib/marketplace-test-isolation";

class EstimatePublishConflictError extends Error {}

function alreadyPublishedResponse(lead: { id: string }) {
  return NextResponse.json({
    success: true,
    lead,
    alreadyPublished: true,
    message: "This project is already live on the Job Board.",
  });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;

    const identity = await resolveHomeownerIdentity();
    if (!identity.success) {
      return NextResponse.json(
        { success: false, error: identity.error },
        { status: identity.status },
      );
    }
    if (hasInvalidMarketplaceTestConfiguration()) {
      return NextResponse.json(
        { success: false, error: "Marketplace test isolation is misconfigured. No job was posted." },
        { status: 503 },
      );
    }

    // Fetch the estimate with selected items and homeowner profile
    const estimate = await prisma.aIEstimate.findFirst({
      where: { id, homeownerId: { in: identity.homeownerIds } },
      include: {
        items: {
          where: { selected: true },
        },
        homeowner: {
          include: {
            homeownerProfile: true,
          },
        },
        lead: {
          select: {
            id: true,
            homeownerId: true,
            title: true,
          },
        },
      },
    });

    if (!estimate) {
      return NextResponse.json(
        { success: false, error: "Estimate not found" },
        { status: 404 },
      );
    }

    if (!estimate.homeownerId) {
      return NextResponse.json(
        {
          success: false,
          error:
            "No homeowner associated with this estimate. Please sign in and try again.",
        },
        { status: 400 },
      );
    }

    if (estimate.leadId) {
      if (
        !estimate.lead ||
        !identity.homeownerIds.includes(estimate.lead.homeownerId)
      ) {
        return NextResponse.json(
          { success: false, error: "The posted job could not be found." },
          { status: 409 },
        );
      }
      return alreadyPublishedResponse(estimate.lead);
    }

    const isTestHomeowner = isMarketplaceTestHomeowner(
      identity.user.dbUserId,
    );

    let body: Record<string, unknown>;
    try {
      const parsedBody: unknown = await request.json();
      if (
        typeof parsedBody !== "object" ||
        parsedBody === null ||
        Array.isArray(parsedBody)
      ) {
        return NextResponse.json(
          { success: false, error: "Invalid request body" },
          { status: 400 },
        );
      }
      body = parsedBody as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid request body" },
        { status: 400 },
      );
    }

    let jobDetails:
      | {
          title: string;
          description: string;
          category: string;
          city: string;
          province: string;
          zipCode: string;
          budget: string;
        }
      | undefined;
    if (body.jobDetails !== undefined) {
      if (
        typeof body.jobDetails !== "object" ||
        body.jobDetails === null ||
        Array.isArray(body.jobDetails)
      ) {
        return NextResponse.json(
          { success: false, error: "Invalid job details" },
          { status: 400 },
        );
      }
      const details = body.jobDetails as Record<string, unknown>;
      const title = typeof details.title === "string" ? details.title.trim() : "";
      const description =
        typeof details.description === "string" ? details.description.trim() : "";
      const category =
        typeof details.category === "string" ? details.category.trim() : "";
      const city = typeof details.city === "string" ? details.city.trim() : "";
      const province =
        typeof details.province === "string" ? details.province.trim() : "";
      const zipCode =
        typeof details.zipCode === "string"
          ? details.zipCode.trim().toUpperCase()
          : "";
      const budget =
        typeof details.budget === "string" ? details.budget.trim() : "";
      if (
        !title ||
        title.length > 100 ||
        !description ||
        description.length > 3000 ||
        !category ||
        category.length > 80 ||
        !city ||
        city.length > 100 ||
        !province ||
        province.length > 50 ||
        zipCode.length > 20 ||
        (zipCode !== "" && !CANADIAN_POSTAL_CODE_REGEX.test(zipCode)) ||
        budget.length > 100
      ) {
        return NextResponse.json(
          { success: false, error: "Please check the project details and try again." },
          { status: 400 },
        );
      }
      jobDetails = { title, description, category, city, province, zipCode, budget };
    }

    if (estimate.items.length === 0 && !jobDetails) {
      return NextResponse.json(
        {
          success: false,
          error:
            "No items selected for posting. Please select at least one item.",
        },
        { status: 400 },
      );
    }

    const itemDescriptions = estimate.items.map(
      (item) =>
        `${item.category}: ${item.description}${item.quantity ? ` (${item.quantity} ${item.unit || "units"})` : ""}`,
    );
    const fullDescription =
      jobDetails?.description ??
      `${estimate.description}\n\n**Selected Items:**\n${itemDescriptions.join("\n")}`;

    // Get location from homeowner profile or use Toronto default
    // Extract city from homeowner profile for proper location tracking
    const city =
      jobDetails?.city || estimate.homeowner?.homeownerProfile?.city || "Toronto";

    // Map city to postal code for the Greater Toronto Area
    // This helps contractors find jobs in their service area
    let zipCode = "M5H 2N2"; // Default Toronto postal code (downtown)

    // Improved postal code mapping based on city
    const cityPostalCodes: Record<string, string> = {
      Toronto: "M5H 2N2",
      Mississauga: "L5B 1M2",
      Brampton: "L6Y 0P6",
      Markham: "L3R 9W3",
      Vaughan: "L4L 4Y7",
      "Richmond Hill": "L4B 3P6",
      Oakville: "L6H 0H3",
      Burlington: "L7R 2G5",
      Ajax: "L1T 0A2",
      Pickering: "L1V 1B8",
      Whitby: "L1N 9B9",
      Oshawa: "L1H 8L7",
      Scarborough: "M1P 4P5",
      Etobicoke: "M9C 1B8",
      "North York": "M2N 5Z7",
    };

    // Use the submitted postal code first, then a city-specific fallback.
    if (jobDetails?.zipCode) {
      zipCode = jobDetails.zipCode;
    } else if (city && cityPostalCodes[city]) {
      zipCode = cityPostalCodes[city];
    }

    // Determine category from estimate items
    const categories = estimate.items.map((item) => item.category);
    // Normalize to the canonical contractor-matching category set — the previous
    // 'General Contractor' fallback was a subscription TIER name, not a real
    // category, and never matched any contractor's entitlement.
    const primaryCategory = normalizeCategory(
      jobDetails?.category || categories[0] || "",
    );

    const submittedPhotos = body.photos === undefined ? [] : body.photos;
    const visualizationUrl = body.visualizationUrl;
    if (
      !Array.isArray(submittedPhotos) ||
      submittedPhotos.length > 10 ||
      !submittedPhotos.every(
        (photo): photo is string => typeof photo === "string",
      ) ||
      (visualizationUrl !== undefined &&
        visualizationUrl !== null &&
        typeof visualizationUrl !== "string")
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid photo selection" },
        { status: 400 },
      );
    }
    const finalPhotos = Array.from(
      new Set(
        submittedPhotos.filter(
          (photo): photo is string => typeof photo === "string",
        ),
      ),
    );
    if (
      typeof visualizationUrl === "string" &&
      !finalPhotos.includes(visualizationUrl)
    ) {
      finalPhotos.push(visualizationUrl);
    }
    if (
      finalPhotos.length > 10 ||
      !privatePhotosBelongTo(finalPhotos, identity.user.dbUserId)
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Photo selection exceeds the limit or contains an unauthorized photo",
        },
        { status: 400 },
      );
    }
    if (
      jobDetails &&
      finalPhotos.length > 0 &&
      body.approvePhotosForPublication !== true
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Please approve sharing these photos before posting.",
        },
        { status: 400 },
      );
    }

    let previousEstimatePhotos: string[] = [];
    try {
      const parsed = JSON.parse(estimate.images || "[]");
      previousEstimatePhotos = Array.isArray(parsed)
        ? parsed.filter((photo: unknown): photo is string => typeof photo === "string")
        : [];
    } catch {
      previousEstimatePhotos = [];
    }

    // Price consistency: the saved AIEstimate row (estimate.minCost/maxCost) is the single
    // source of truth for the project's price range — it is NEVER recalculated here from
    // the currently-selected items (that was the bug: selecting/deselecting items produced
    // a different "average" budget than the range the homeowner saw on the review page).
    // The homeowner may deliberately override the suggested posting budget on the review
    // page; if they did, `body.budget` carries that explicit choice through. Otherwise we
    // fall back to the same `recommended` value the review page displayed by default.
    const pricing = normalizeEstimatePricing(estimate);
    const submittedBudget =
      typeof body.budget === "number"
        ? body.budget
        : typeof body.budget === "string"
          ? parseFloat(body.budget)
          : Number.NaN;
    const finalBudget =
      jobDetails?.budget ||
      (Number.isFinite(submittedBudget) && submittedBudget > 0
        ? Math.round(submittedBudget).toString()
        : pricing.recommended.toString());

    if (process.env.NODE_ENV !== "production") {
      console.log("[POST-TO-JOB-BOARD] Price consistency check", {
        estimateId: estimate.id,
        originalLow: pricing.low,
        originalHigh: pricing.high,
        recommended: pricing.recommended,
        homeownerEditedBudget:
          submittedBudget !== pricing.recommended ? finalBudget : null,
        finalLeadBudget: finalBudget,
      });
    }

    let lead: Awaited<ReturnType<typeof prisma.lead.create>>;
    let updatedEstimate: Awaited<
      ReturnType<typeof prisma.aIEstimate.findFirstOrThrow>
    >;
    try {
      ({ lead, updatedEstimate } = await prisma.$transaction(async (tx) => {
        const lead = await tx.lead.create({
          data: {
            title: marketplaceTestJobTitle(
              jobDetails?.title ??
                `Home Renovation: ${estimate.description.substring(0, 50)}${estimate.description.length > 50 ? "..." : ""}`,
              isTestHomeowner,
            ),
            description: fullDescription,
            budget: finalBudget,
            city: jobDetails?.city ?? null,
            province: jobDetails?.province ?? null,
            zipCode,
            category: primaryCategory,
            status: "open",
            published: true,
            isSeeded: isTestHomeowner,
            homeownerId: isTestHomeowner
              ? identity.user.dbUserId
              : estimate.homeownerId!,
            photos: JSON.stringify(finalPhotos),
          },
        });

        const claimed = await tx.aIEstimate.updateMany({
          where: {
            id,
            homeownerId: { in: identity.homeownerIds },
            leadId: null,
          },
          data: {
            leadId: lead.id,
            status: "posted",
            isPublic: !isTestHomeowner,
            images: JSON.stringify(finalPhotos),
            imageCount: finalPhotos.length,
          },
        });
        if (claimed.count !== 1) {
          throw new EstimatePublishConflictError();
        }

        await tx.savedProject.updateMany({
          where: {
            aiEstimateId: id,
            homeownerId: { in: identity.homeownerIds },
            status: "draft",
            postedAsLeadId: null,
          },
          data: {
            status: "posted",
            postedAsLeadId: lead.id,
            photos: JSON.stringify(finalPhotos),
            ...(jobDetails
              ? {
                  title: lead.title,
                  description: jobDetails.description,
                  category: primaryCategory,
                  city: jobDetails.city,
                  province: jobDetails.province,
                  zipCode: jobDetails.zipCode || zipCode,
                  budget: finalBudget,
                }
              : isTestHomeowner
                ? { title: lead.title }
              : {}),
          },
        });

        const updatedEstimate = await tx.aIEstimate.findFirstOrThrow({
          where: { id, homeownerId: { in: identity.homeownerIds } },
        });
        return { lead, updatedEstimate };
      }));
    } catch (error) {
      if (error instanceof EstimatePublishConflictError) {
        const publishedEstimate = await prisma.aIEstimate.findFirst({
          where: { id, homeownerId: { in: identity.homeownerIds } },
          select: {
            lead: {
              select: {
                id: true,
                homeownerId: true,
                title: true,
              },
            },
          },
        });
        if (
          publishedEstimate?.lead &&
          identity.homeownerIds.includes(publishedEstimate.lead.homeownerId)
        ) {
          return alreadyPublishedResponse(publishedEstimate.lead);
        }
      }
      throw error;
    }
    if (!isTestHomeowner) {
      await deleteUnreferencedPrivatePhotos(
        previousEstimatePhotos.filter((photo) => !finalPhotos.includes(photo)),
      );
    }

    // 🚀 NOTIFY ALL CONTRACTORS IMMEDIATELY about this new job
    try {
      // Resolve city: prefer homeowner profile city, then derive from postal code
      const homeownerWithProfile = await prisma.user.findUnique({
        where: { id: lead.homeownerId },
        include: { homeownerProfile: true },
      });

      const resolvedCity =
        lead.city ||
        homeownerWithProfile?.homeownerProfile?.city ||
        postalCodeToCity(lead.zipCode) ||
        undefined;

      await NotificationService.notifyAllContractors({
        leadId: lead.id,
        title: lead.title,
        description: lead.description,
        budget: lead.budget,
        category: lead.category, // was omitted → all contractors got teaser instead of full
        ...(resolvedCity ? { city: resolvedCity } : {}),
        createdAt: lead.createdAt.toISOString(),
        isSeeded: lead.isSeeded,
      });
    } catch (notificationError) {
      console.error(
        "Failed to notify contractors, but job was posted:",
        notificationError,
      );
      // Continue - job post succeeded even if notifications failed
    }

    return NextResponse.json({
      success: true,
      estimate: updatedEstimate,
      lead: lead,
      hasVisualization: !!visualizationUrl,
      message: visualizationUrl
        ? "Successfully posted to job board with AI visualization and notified all contractors! 🎨"
        : "Successfully posted to job board and notified all contractors!",
    });
  } catch (error: any) {
    if (error instanceof EstimatePublishConflictError) {
      return NextResponse.json(
        { success: false, error: "Estimate already posted to job board" },
        { status: 409 },
      );
    }
    console.error("Error posting estimate to job board:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to post to job board" },
      { status: 500 },
    );
  }
}
