import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { contractorProfileSchema } from "@/lib/validation/schemas";
import { getContractorMetrics } from "@/lib/contractor-metrics";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const requestedUserId = searchParams.get("userId");
    let userId = requestedUserId;

    if (!userId) {
      const authResult = await resolveAuthUser();
      if ("error" in authResult) {
        return NextResponse.json(
          { error: authResult.error },
          { status: authResult.status },
        );
      }
      userId = authResult.user.dbUserId;
    }

    const user = await prisma.user.findFirst({
      where: { OR: [{ id: userId }, { clerkUserId: userId }] },
      select: {
        id: true,
        role: true,
        contractorProfile: {
          select: {
            companyName: true,
            trade: true,
            bio: true,
            city: true,
            serviceRadiusKm: true,
            website: true,
            phone: true,
            verified: true,
            avgRating: true,
            reviewCount: true,
            completedJobs: true,
            categories: true,
            profilePhoto: true,
            avgResponseTimeMinutes: true,
            responseTimeLabel: true,
            portfolio: {
              where: { isPublic: true },
              orderBy: { createdAt: "desc" },
              take: 12,
              select: {
                id: true,
                title: true,
                description: true,
                projectType: true,
                imageUrl: true,
                createdAt: true,
              },
            },
          },
        },
      },
    });
    if (!user || !user.contractorProfile) {
      return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    }
    if (user.role !== "contractor") {
      return NextResponse.json(
        { error: "Contractor profile access required" },
        { status: requestedUserId ? 404 : 403 },
      );
    }
    const profile = user.contractorProfile;

    // Compute metrics from the shared utility (single source of truth)
    const metrics = await getContractorMetrics(user.id);

    return NextResponse.json({
      profile: {
        ...profile,
        jobsAccepted: metrics.jobsAccepted,
        jobsCompleted: metrics.jobsCompleted,
        conversionRate: metrics.conversionRate,
      },
    });
  } catch (error) {
    console.error("Error fetching contractor profile:", error);
    return NextResponse.json(
      { error: "Failed to fetch profile" },
      { status: 500 },
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json(
        { error: authResult.error },
        { status: authResult.status },
      );
    }
    const userId = authResult.user.dbUserId;

    const body = await request.json();
    const { displayName, ...contractorData } = body;
    const validatedData = contractorProfileSchema.parse(contractorData);

    // Check if user has contractor role
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });

    if (!user || user.role !== "contractor") {
      return NextResponse.json(
        { error: "Only contractors can update contractor profiles" },
        { status: 403 },
      );
    }

    // Update user displayName if provided
    if (displayName !== undefined) {
      await prisma.user.update({
        where: { id: userId },
        data: { displayName: displayName || null },
      });
    }

    // Build the update/create data object, filtering out undefined values
    const profileData: any = {
      companyName: validatedData.companyName,
      trade: validatedData.trade,
      serviceRadiusKm: validatedData.serviceRadiusKm,
    };

    if (validatedData.bio !== undefined) {
      profileData.bio = validatedData.bio;
    }
    if (validatedData.city !== undefined) {
      profileData.city = validatedData.city;
    }
    if (validatedData.website !== undefined) {
      profileData.website = validatedData.website;
    }
    if (validatedData.phone !== undefined) {
      profileData.phone = validatedData.phone;
    }

    // Update or create profile
    const profile = await prisma.contractorProfile.upsert({
      where: { userId },
      update: profileData,
      create: {
        userId,
        ...profileData,
      },
      include: {
        user: {
          select: {
            email: true,
            createdAt: true,
          },
        },
      },
    });

    return NextResponse.json({ profile });
  } catch (error) {
    console.error("Error updating contractor profile:", error);

    return NextResponse.json(
      { error: "Failed to update profile" },
      { status: 500 },
    );
  }
}
