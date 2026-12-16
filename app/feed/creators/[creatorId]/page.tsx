import type { Metadata } from "next";
import InspirationFeed from "@/components/InspirationFeed";
import { prisma } from "@/lib/prisma";
import { isInspirationFeedEnabled } from "@/lib/inspiration/feature-flags";
import {
  isOfficialInspirationPublisher,
  inspirationPublisherName,
  reviewedInspirationImageWhere,
} from "@/lib/inspiration/safety";

interface CreatorPageProps {
  params: { creatorId: string };
}

async function getCreator(creatorId: string) {
  if (!isInspirationFeedEnabled()) return null;
  return prisma.inspirationPost
    .findFirst({
      where: {
        authorId: creatorId,
        status: "published",
        publishedAt: { not: null },
        ...reviewedInspirationImageWhere,
      },
      orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
      select: {
        author: {
          select: {
            displayName: true,
            email: true,
            role: true,
            contractorProfile: {
              select: { companyName: true, isActive: true },
            },
          },
        },
      },
    })
    .catch(() => null);
}

type Creator = NonNullable<Awaited<ReturnType<typeof getCreator>>>["author"];

function getCreatorName(creator: Creator | null | undefined) {
  const name = inspirationPublisherName(
    creator?.role,
    creator?.role === "contractor" && creator.contractorProfile?.isActive
      ? creator.contractorProfile.companyName
      : null,
    creator?.displayName,
    creator?.email,
  );
  return {
    name,
    official: isOfficialInspirationPublisher(creator?.role, creator?.email),
  };
}

export async function generateMetadata({
  params,
}: CreatorPageProps): Promise<Metadata> {
  const creator = (await getCreator(params.creatorId))?.author;
  const { name } = getCreatorName(creator);
  return {
    title: `${name}'s renovation inspiration`,
    description: `Explore public renovation inspiration shared by ${name} on QuoteXbert.`,
    robots: { index: false, follow: true },
  };
}

export default async function CreatorInspirationPage({
  params,
}: CreatorPageProps) {
  const creator = (await getCreator(params.creatorId))?.author;
  const { name, official } = getCreatorName(creator);
  return (
    <main className="min-h-screen bg-[#fffafc] px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto mb-7 max-w-6xl">
        <p className="text-sm font-black uppercase tracking-[0.18em] text-brand">
          {official ? "Official QuoteXbert account" : "Community creator"}
        </p>
        <h1 className="mt-2 text-3xl font-black text-[#260611]">
          {official ? name : "Renovation inspiration"}
        </h1>
      </div>
      <InspirationFeed creatorId={params.creatorId} />
    </main>
  );
}
