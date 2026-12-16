import type { Metadata } from "next";
import InspirationFeed from "@/components/InspirationFeed";
import { prisma } from "@/lib/prisma";
import { isInspirationFeedEnabled } from "@/lib/inspiration/feature-flags";
import {
  inspirationPublisherName,
  reviewedInspirationImageWhere,
} from "@/lib/inspiration/safety";

interface CreatorPageProps {
  params: { creatorId: string };
}

export async function generateMetadata({
  params,
}: CreatorPageProps): Promise<Metadata> {
  const post = isInspirationFeedEnabled()
    ? await prisma.inspirationPost
        .findFirst({
          where: {
            authorId: params.creatorId,
            status: "published",
            publishedAt: { not: null },
            ...reviewedInspirationImageWhere,
          },
          select: {
            author: {
              select: {
                displayName: true,
                role: true,
                contractorProfile: {
                  select: { companyName: true, isActive: true },
                },
              },
            },
          },
        })
        .catch(() => null)
    : null;
  const creator = post?.author;
  const name = inspirationPublisherName(
    creator?.role,
    creator?.role === "contractor" && creator.contractorProfile?.isActive
      ? creator.contractorProfile.companyName
      : null,
    creator?.displayName,
  );
  return {
    title: `${name}'s renovation inspiration`,
    description: `Explore public renovation inspiration shared by ${name} on QuoteXbert.`,
    robots: { index: false, follow: true },
  };
}

export default function CreatorInspirationPage({ params }: CreatorPageProps) {
  return (
    <main className="min-h-screen bg-[#fffafc] px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto mb-7 max-w-6xl">
        <p className="text-sm font-black uppercase tracking-[0.18em] text-brand">
          Community creator
        </p>
        <h1 className="mt-2 text-3xl font-black text-[#260611]">
          Renovation inspiration
        </h1>
      </div>
      <InspirationFeed creatorId={params.creatorId} />
    </main>
  );
}
