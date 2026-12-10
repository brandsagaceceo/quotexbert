import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export class SavedProjectPublishConflictError extends Error {
  constructor(message = "This project has already been published or updated.") {
    super(message);
    this.name = "SavedProjectPublishConflictError";
  }
}

export class SavedProjectPublishValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SavedProjectPublishValidationError";
  }
}

export function resolveSavedProjectPostingLocation(project: {
  city?: string | null;
  province?: string | null;
  location?: string | null;
  zipCode?: string | null;
}) {
  const [locationCity, locationProvince] = (project.location || "").split(",");
  const city = project.city?.trim() || locationCity?.trim() || "";
  const province = project.province?.trim() || locationProvince?.trim() || "";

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

  return {
    city,
    province,
    zipCode: project.zipCode?.trim() || null,
  };
}

type PublishingClient = Pick<typeof prisma, "$transaction">;

export async function publishSavedProject(
  projectId: string,
  homeownerIds: string[],
  createLeadData: (
    project: Prisma.SavedProjectGetPayload<{
      omit: { privateCustomerId: true; contractorQuotedValueCents: true };
      include: {
        aiEstimate: { select: { homeownerId: true } };
        postedAsLead: true;
      };
    }> & { homeownerId: string },
  ) => Prisma.LeadUncheckedCreateInput,
  client: PublishingClient = prisma,
) {
  try {
    return await client.$transaction(async (tx) => {
      const project = await tx.savedProject.findFirst({
        where: { id: projectId, homeownerId: { in: homeownerIds } },
        omit: { privateCustomerId: true, contractorQuotedValueCents: true },
        include: {
          aiEstimate: { select: { homeownerId: true } },
          postedAsLead: true,
        },
      });

      if (!project) {
        const exists = await tx.savedProject.findUnique({
          where: { id: projectId },
          select: { id: true },
        });
        return { kind: exists ? "forbidden" : "not_found" } as const;
      }
      if (!project.homeownerId || !homeownerIds.includes(project.homeownerId)) {
        return { kind: "forbidden" } as const;
      }

      if (project.postedAsLeadId && project.postedAsLead) {
        return {
          kind: "already_published",
          lead: project.postedAsLead,
          savedProject: project,
        } as const;
      }
      if (project.status === "posted" || project.postedAsLeadId) {
        throw new SavedProjectPublishConflictError();
      }
      if (
        project.aiEstimateId &&
        (!project.aiEstimate ||
          !project.aiEstimate.homeownerId ||
          !homeownerIds.includes(project.aiEstimate.homeownerId))
      ) {
        throw new SavedProjectPublishConflictError(
          "The linked estimate does not belong to this homeowner.",
        );
      }

      const lead = await tx.lead.create({ data: createLeadData({ ...project, homeownerId: project.homeownerId }) });
      const claimed = await tx.savedProject.updateMany({
        where: {
          id: project.id,
          homeownerId: { in: homeownerIds },
          status: project.status,
          postedAsLeadId: null,
        },
        data: {
          status: "posted",
          postedAsLeadId: lead.id,
          ...(lead.isSeeded ? { title: lead.title } : {}),
        },
      });

      if (claimed.count !== 1) {
        throw new SavedProjectPublishConflictError();
      }

      if (project.aiEstimateId) {
        await tx.aIEstimate.updateMany({
          where: {
            id: project.aiEstimateId,
            homeownerId: { in: homeownerIds },
          },
          data: {
            status: "posted",
            isPublic: !lead.isSeeded,
            leadId: lead.id,
          },
        });
      }

      const savedProject = await tx.savedProject.findUniqueOrThrow({
        where: { id: project.id },
        omit: { privateCustomerId: true, contractorQuotedValueCents: true },
        include: {
          postedAsLead: true,
          aiEstimate: { include: { items: true } },
        },
      });

      return { kind: "published", lead, savedProject } as const;
    });
  } catch (error) {
    if (error instanceof SavedProjectPublishConflictError) {
      return { kind: "conflict", error: error.message } as const;
    }
    throw error;
  }
}
