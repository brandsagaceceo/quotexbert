/**
 * server-auth.ts
 *
 * Shared server-side auth + DB-user resolution utilities for API routes.
 *
 * Background:
 *   Clerk assigns each user a stable `clerkUserId` (e.g. "user_abc123").
 *   The app has two user-record creation paths:
 *     1. Via Clerk webhook — User.id = UUID,       User.clerkUserId = clerkId
 *     2. Via /api/user/role — User.id = clerkId,  User.clerkUserId = null
 *
 *   Resolve the linked Clerk identity first, then fall back to the legacy
 *   Clerk-ID primary key so both user paths select a deterministic record.
 */

import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import type { NextResponse } from "next/server";

export interface ResolvedUser {
  /** DB User.id — always a consistent UUID or clerkId, use THIS for all ownership comparisons */
  dbUserId: string;
  /** Raw Clerk session user ID (may equal dbUserId on the role-selection path) */
  clerkUserId: string;
  email: string;
  name: string | null;
}

/**
 * Resolves the currently authenticated Clerk session to a DB User record.
 *
 * Returns { user } on success, or { error, status } if authentication fails
 * or the user is not found.
 *
 * Usage:
 *   const result = await resolveAuthUser();
 *   if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status });
 *   const { user } = result;
 */
export async function resolveAuthUser(): Promise<
  | { user: ResolvedUser }
  | { error: string; status: 401 | 404 }
> {
  const { userId: clerkId } = await auth();

  if (!clerkId) {
    return { error: "Authentication required", status: 401 };
  }

  const userSelect = { id: true, email: true, name: true } as const;
  const dbUser =
    (await prisma.user.findUnique({
      where: { clerkUserId: clerkId },
      select: userSelect,
    })) ??
    (await prisma.user.findUnique({
      where: { id: clerkId },
      select: userSelect,
    }));

  if (!dbUser) {
    return { error: "User not found", status: 404 };
  }

  return {
    user: {
      dbUserId: dbUser.id,
      clerkUserId: clerkId,
      email: dbUser.email,
      name: dbUser.name,
    },
  };
}

export function matchesResolvedUserId(
  requestedUserId: string | null,
  user: Pick<ResolvedUser, "dbUserId" | "clerkUserId">,
): boolean {
  return requestedUserId === user.dbUserId || requestedUserId === user.clerkUserId;
}
