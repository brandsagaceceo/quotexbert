import type { Metadata } from "next";
import InspirationFeed from "@/components/InspirationFeed";
import { prisma } from "@/lib/prisma";

interface CreatorPageProps {
  params: { creatorId: string };
}

export async function generateMetadata({
  params,
}: CreatorPageProps): Promise<Metadata> {
  const creator = await prisma.user
    .findUnique({
      where: { id: params.creatorId },
      select: {
        displayName: true,
        role: true,
        contractorProfile: { select: { companyName: true, isActive: true } },
      },
    })
    .catch(() => null);
  const name =
    creator?.role === "contractor" && creator.contractorProfile?.isActive
      ? creator.contractorProfile.companyName
      : creator?.displayName || "QuoteXbert member";
  return {
    title: `${safeName(name)}'s renovation inspiration`,
    description: `Explore public renovation inspiration shared by ${safeName(name)} on QuoteXbert.`,
    robots: { index: false, follow: true },
  };
}

export default function CreatorInspirationPage({ params }: CreatorPageProps) {
  return (
    <main className="min-h-screen bg-[#fffafc] px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto mb-7 max-w-6xl">
        <p className="text-sm font-black uppercase tracking-[0.18em] text-[#800020]">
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

function safeName(value: string) {
  return value.length <= 80 && !/[@+]|\d{7,}|https?:\/\/|www\./i.test(value)
    ? value
    : "QuoteXbert member";
}
