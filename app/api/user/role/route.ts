import { auth, clerkClient } from "@clerk/nextjs/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const SELF_SERVICE_ROLES = new Set(["homeowner", "contractor"]);
const ADMIN_EMAILS = (
  process.env.ADMIN_EMAILS || "brandsagaceo@gmail.com,quotexbert@gmail.com"
)
  .split(",")
  .map((email) => email.trim().toLowerCase());

export async function GET() {
  try {
    const { userId } = await auth();
    
    if (!userId) {
      // Health check mode if not authenticated
      const userCount = await prisma.user.count();
      return NextResponse.json({ 
        status: 'ok',
        databaseConnected: true,
        userCount,
        databaseUrl: process.env.DATABASE_URL ? 'Set (length: ' + process.env.DATABASE_URL.length + ')' : 'NOT SET'
      });
    }
    
    // Check if user exists in database.
    // Must search by BOTH id and clerkUserId because webhook-created users
    // have User.id = UUID and User.clerkUserId = clerkId, while role-selection
    // created users have User.id = clerkId directly.
    const userSelect = {
      id: true,
      role: true,
      contractorProfile: { select: { profilePhoto: true } },
      homeownerProfile: { select: { profilePhoto: true } },
    } as const;
    let user =
      (await prisma.user.findUnique({
        where: { clerkUserId: userId },
        select: userSelect,
      })) ??
      (await prisma.user.findUnique({
        where: { id: userId },
        select: userSelect,
      }));
    
    // If user doesn't exist, auto-create them WITHOUT a role (they must select during onboarding)
    if (!user) {
      try {
        const client = await clerkClient();
        const clerkUser = await client.users.getUser(userId);
        const email = clerkUser.emailAddresses[0]?.emailAddress || `${userId}@clerk.user`;
        const userName: string = clerkUser.firstName 
          ? `${clerkUser.firstName} ${clerkUser.lastName || ''}`.trim() 
          : email.split('@')[0] || 'User';

        // Check if a user with the same email already exists (e.g. seeded data).
        // If so, link the Clerk ID to the existing record instead of creating a duplicate.
        const existingByEmail = await prisma.user.findUnique({
          where: { email },
          select: { id: true, role: true, contractorProfile: { select: { profilePhoto: true } }, homeownerProfile: { select: { profilePhoto: true } } }
        });
        if (existingByEmail) {
          await prisma.user.update({ where: { email }, data: { clerkUserId: userId } });
          user = existingByEmail;
        } else {
          // Create user WITHOUT a role — they must select during onboarding
          user = await prisma.user.create({
            data: {
              id: userId,
              email: email,
              name: userName,
              clerkUserId: userId,
              role: null
            },
            select: {
              id: true,
              role: true,
              contractorProfile: { select: { profilePhoto: true } },
              homeownerProfile: { select: { profilePhoto: true } }
            }
          });
        }
      } catch (error) {
        console.error('Error creating user:', error);
        // Return null if creation fails - user must select role
        user = { id: userId, role: null, contractorProfile: null, homeownerProfile: null };
      }
    }

    const profilePhoto = (user as any)?.contractorProfile?.profilePhoto || (user as any)?.homeownerProfile?.profilePhoto || null;
    return NextResponse.json({ 
      role: user?.role || null,
      profilePhoto
    });
  } catch (error) {
    return NextResponse.json({ 
      status: 'error',
      databaseConnected: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      databaseUrl: process.env.DATABASE_URL ? 'Set (length: ' + process.env.DATABASE_URL.length + ')' : 'NOT SET'
    }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body: unknown = await req.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid role" }, { status: 400 });
    }
    const role = (body as { role?: unknown }).role;
    if (typeof role !== "string" || !SELF_SERVICE_ROLES.has(role)) {
      return NextResponse.json({ error: "Invalid role" }, { status: 400 });
    }

    // Get user info from Clerk
    const client = await clerkClient();
    const clerkUser = await client.users.getUser(userId);
    const email =
      clerkUser.emailAddresses[0]?.emailAddress || `${userId}@clerk.user`;

    // Administrator status is provisioned outside self-service onboarding.
    // Keep existing DB, Clerk-metadata, and allowlisted admins unchanged.
    const [linkedIdentityUser, directIdentityUser, existingUser] = await Promise.all([
      prisma.user.findUnique({
        where: { clerkUserId: userId },
        select: { id: true, role: true },
      }),
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true },
      }),
      prisma.user.findUnique({
        where: { email },
        select: { id: true, role: true },
      }),
    ]);
    const existingIdentityUser = linkedIdentityUser ?? directIdentityUser;
    const isProvisionedAdmin =
      existingIdentityUser?.role === "admin" ||
      existingUser?.role === "admin" ||
      clerkUser.publicMetadata?.role === "admin" ||
      ADMIN_EMAILS.includes(email.toLowerCase());

    if (isProvisionedAdmin) {
      return NextResponse.json(
        { error: "Administrator roles cannot be changed through self-service" },
        { status: 403 },
      );
    }

    if (
      existingIdentityUser &&
      existingUser &&
      existingIdentityUser.id !== existingUser.id
    ) {
      return NextResponse.json(
        { error: "Account identity conflict; contact support" },
        { status: 409 },
      );
    }

    const userToUpdate = existingIdentityUser ?? existingUser;

    // Update user metadata in Clerk
    await client.users.updateUserMetadata(userId, {
      publicMetadata: {
        role: role,
      },
    });

    // Create or update user in database
    // Generate proper name with fallback logic
    let userName = `${clerkUser.firstName || ''} ${clerkUser.lastName || ''}`.trim();
    if (!userName) {
      // Use email prefix as name (e.g., 'john.doe@gmail.com' -> 'john doe')
      const emailPrefix = email.split('@')[0] || '';
      userName = emailPrefix ? emailPrefix.replace(/[._-]/g, ' ').trim() : 'User';
      if (!userName) userName = 'User';
    }
    if (!userName) {
      userName = 'User';
    }

    if (process.env.NODE_ENV === 'development') {
      console.log('[API/user/role][POST]', { userId, email, userName, role });
    }

    // Check if a user already exists by email to avoid duplicate email constraint errors
    let resolvedUserId: string;

    if (userToUpdate) {
      await prisma.user.update({
        where: { id: userToUpdate.id },
        data: { email, role, name: userName, clerkUserId: userId },
      });
      resolvedUserId = userToUpdate.id;
    } else {
      // No user with this email — create fresh record
      await prisma.user.create({
        data: {
          id: userId,
          email,
          name: userName,
          role,
          clerkUserId: userId,
        },
      });
      resolvedUserId = userId;
    }

    // Ensure the role-specific profile row exists so saves never fail on first attempt.
    // Uses upsert (no-op if already exists).
    if (role === "contractor") {
      await prisma.contractorProfile.upsert({
        where: { userId: resolvedUserId },
        update: {},
        create: { userId: resolvedUserId, companyName: userName || "My Company", trade: "General" },
      });
      console.log('[API/user/role] contractor profile ensured for', resolvedUserId);
    } else if (role === "homeowner") {
      await prisma.homeownerProfile.upsert({
        where: { userId: resolvedUserId },
        update: {},
        create: { userId: resolvedUserId, name: userName || "" },
      });
      console.log('[API/user/role] homeowner profile ensured for', resolvedUserId);
    }

    console.log('User role updated successfully:', role);

    // Send role-specific welcome email — only on first role selection (was null before)
    const isFirstRoleSet = !userToUpdate || userToUpdate.role === null;
    if (isFirstRoleSet) {
      try {
        const { sendWelcomeEmail, sendContractorOnboardingOfferEmail } = await import('@/lib/email');
        const welcomeResult = await sendWelcomeEmail({ id: resolvedUserId, email, name: userName, role });
        if (welcomeResult.success) {
          console.log(`[USER/ROLE] Role-specific welcome email sent to ${email} (role=${role})`);
        } else {
          console.warn(`[USER/ROLE] Welcome email not sent (role=${role}):`, welcomeResult.error);
        }
        if (role === 'contractor') {
          const offerResult = await sendContractorOnboardingOfferEmail({ id: resolvedUserId, email, name: userName });
          console.log(`[USER/ROLE] Contractor onboarding offer result for ${email}:`, offerResult);
        }
      } catch (welcomeErr) {
        console.error('[USER/ROLE] Failed to send welcome email (non-fatal):', welcomeErr);
      }
    }

    // Return success with a flag to reload the session
    return NextResponse.json({ success: true, role, refreshSession: true });
  } catch (error) {
    console.error("Error updating user role:", error);

    return NextResponse.json(
      { error: "Something went wrong while saving your role. Please try again." },
      { status: 500 },
    );
  }
}
