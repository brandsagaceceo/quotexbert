import { NextRequest, NextResponse } from "next/server";
import { resolveHomeownerIdentity } from "@/lib/homeowner-auth";
import {
  approvedProjectPhotos,
  parseApprovedPhotoSelection,
  privatePhotosBelongTo,
} from "@/lib/private-photo-records";
import {
  publishSavedProject,
  SavedProjectPublishConflictError,
  SavedProjectPublishValidationError,
} from "@/lib/saved-project-publishing";
import { NotificationService } from "@/lib/notifications";
import { sendJobPostedEmail } from "@/lib/email";
import {
  hasInvalidMarketplaceTestConfiguration,
  isMarketplaceTestHomeowner,
  marketplaceTestJobTitle,
} from "@/lib/marketplace-test-isolation";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const identity = await resolveHomeownerIdentity();
    if (!identity.success) {
      return NextResponse.json(
        { error: identity.error },
        { status: identity.status },
      );
    }
    if (hasInvalidMarketplaceTestConfiguration()) {
      return NextResponse.json(
        { error: "Marketplace test isolation is misconfigured. No job was posted." },
        { status: 503 },
      );
    }

    let body: unknown = {};
    const rawBody = await request.text();
    if (rawBody.trim()) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
      }
    }
    const approvedPhotos = parseApprovedPhotoSelection(body);
    if (
      approvedPhotos === null ||
      !privatePhotosBelongTo(approvedPhotos, identity.user.dbUserId)
    ) {
      return NextResponse.json(
        { error: "Invalid or unauthorized photo selection" },
        { status: 400 },
      );
    }

    const { id: projectId } = await params;
    const result = await publishSavedProject(
      projectId,
      identity.homeownerIds,
      (project) => {
        const city =
          project.city?.trim() || project.location?.split(",")[0]?.trim() || "";
        const province =
          project.province?.trim() ||
          project.location?.split(",")[1]?.trim() ||
          "";

        if (!city) {
          throw new SavedProjectPublishValidationError(
            "City is required to post on the job board. Please edit and add your city first.",
          );
        }
        if (!province) {
          throw new SavedProjectPublishValidationError(
            "Province is required to post on the job board. Please edit and add your province first.",
          );
        }

        const photos = approvedProjectPhotos(project.photos, approvedPhotos);
        if (!photos) {
          throw new SavedProjectPublishValidationError(
            "Only photos attached to this project can be approved for publication.",
          );
        }

        const isTestHomeowner = isMarketplaceTestHomeowner(
          identity.user.dbUserId,
        );
        return {
          homeownerId: isTestHomeowner
            ? identity.user.dbUserId
            : project.homeownerId,
          title: marketplaceTestJobTitle(project.title, isTestHomeowner),
          description: project.description,
          category: project.category,
          city,
          province,
          zipCode: project.zipCode || null,
          budget: project.budget || null,
          photos: JSON.stringify(photos),
          status: "open",
          published: true,
          isSeeded: isTestHomeowner,
        };
      },
    );

    if (result.kind === "forbidden") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (result.kind === "not_found") {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    if (result.kind === "conflict") {
      return NextResponse.json({ error: result.error }, { status: 409 });
    }

    if (result.kind === "already_published") {
      if (!result.lead) {
        return NextResponse.json(
          { error: "Published project is missing its job-board record" },
          { status: 409 },
        );
      }
      return NextResponse.json({
        success: true,
        lead: result.lead,
        alreadyPublished: true,
      });
    }

    if (!result.lead) {
      return NextResponse.json(
        { error: "Published project is missing its job-board record" },
        { status: 409 },
      );
    }
    const { lead } = result;

    NotificationService.notifyAllContractors({
      leadId: lead.id,
      title: lead.title,
      description: lead.description,
      category: lead.category,
      city: lead.city || undefined,
      province: lead.province || undefined,
      budget: null,
      isSeeded: lead.isSeeded,
    }).catch((err) =>
      console.error("[Publish] notifyAllContractors error:", err),
    );

    if (!lead.isSeeded) {
      sendJobPostedEmail({
        homeowner: {
          id: identity.user.dbUserId,
          email: identity.user.email,
          name: identity.user.name,
        },
        job: {
          id: lead.id,
          title: lead.title,
          category: lead.category,
          city: lead.city || "",
          province: lead.province || "",
          ...(lead.zipCode ? { zipCode: lead.zipCode } : {}),
        },
      }).catch((err) =>
        console.error("[Publish] sendJobPostedEmail error:", err),
      );
    }

    return NextResponse.json({ success: true, lead });
  } catch (error) {
    if (error instanceof SavedProjectPublishConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof SavedProjectPublishValidationError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    console.error("[Publish SavedProject] Error:", error);
    return NextResponse.json(
      { error: "Failed to publish project" },
      { status: 500 },
    );
  }
}
