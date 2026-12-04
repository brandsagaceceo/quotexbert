"use server";

import { z } from "zod";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { sendLeadEmail, sendJobPostedEmail } from "@/lib/email";
import { NotificationService } from "@/lib/notifications";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { CANADIAN_POSTAL_CODE_REGEX } from "@/lib/validation/schemas";
import { postalCodeToCity } from "@/lib/postal-to-city";
import { privatePhotosBelongTo } from "@/lib/private-photo-records";
import {
  createAiHqReviewConsentData,
  getAiHqReviewRegion,
  isAiHqReviewConsentEnabled,
} from "@/lib/ai-hq-review-consent-data";

const leadSchema = z.object({
  city: z
    .string()
    .min(1, "City or location is required")
    .max(100, "City must be 100 characters or less")
    .transform((val) => val.trim()),
  province: z
    .string()
    .min(1, "Province is required")
    .max(50, "Province must be 50 characters or less")
    .transform((val) => val.trim()),
  postalCode: z
    .string()
    .optional()
    .default("")
    .transform((val) => val.trim().toUpperCase())
    .refine(
      (val) => val === "" || CANADIAN_POSTAL_CODE_REGEX.test(val),
      { message: "Please enter a valid postal code like L1B 1E4." },
    ),
  projectType: z
    .string()
    .min(1, "Project type is required")
    .max(80, "Project type must be 80 characters or less"),
  title: z
    .string()
    .min(1, "Project title is required")
    .max(100, "Project title must be 100 characters or less"),
  description: z
    .string()
    .min(1, "Description is required")
    .max(3000, "Description must be 3000 characters or less"),
  budget: z.string().optional(), // Optional budget from form
  photos: z.array(z.string()).optional().default([]), // Array of photo URLs
  aiHqReviewConsent: z.boolean().default(false),
  website: z.string().optional(), // Honeypot field
});

// Simple in-memory rate limiting for development
const rateLimitMap = new Map<string, { count: number; resetTime: number }>();
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW = 10 * 60 * 1000; // 10 minutes

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const existing = rateLimitMap.get(ip);

  if (!existing || now > existing.resetTime) {
    rateLimitMap.set(ip, { count: 1, resetTime: now + RATE_LIMIT_WINDOW });
    return true;
  }

  if (existing.count >= RATE_LIMIT_MAX) {
    return false;
  }

  existing.count++;
  return true;
}

function generateEstimate(
  projectType: string,
  description: string,
  postalCode: string,
): string {
  // Simple deterministic estimate based on hash of inputs
  const hash = (projectType + description + postalCode)
    .split("")
    .reduce((a, b) => {
      a = (a << 5) - a + b.charCodeAt(0);
      return a & a;
    }, 0);

  const baseAmount = Math.abs(hash % 10000) + 2000; // $2,000 - $12,000
  const maxAmount = baseAmount + (Math.abs(hash % 5000) + 1000); // Add $1,000 - $6,000

  return `$${baseAmount.toLocaleString()} - $${maxAmount.toLocaleString()}`;
}

export async function submitLead(formData: FormData) {
  const requestId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  
  try {
    console.log(`[submitLead:${requestId}] Starting lead submission`);
    
    // Get IP and user agent
    const headersList = await headers();
    const forwardedFor = headersList.get("x-forwarded-for");
    const ip = forwardedFor
      ? (forwardedFor.split(",")[0]?.trim() ?? "unknown")
      : "unknown";
    const userAgent = headersList.get("user-agent") || "unknown";

    // Parse and validate input
    const rawData = {
      city: (formData.get("city") as string) || "",
      province: (formData.get("province") as string) || "",
      postalCode: formData.get("postalCode") as string,
      projectType: formData.get("projectType") as string,
      title: formData.get("title") as string,
      description: formData.get("description") as string,
      budget: (formData.get("budget") as string) || undefined,
      photos: formData.get("photos") ? JSON.parse(formData.get("photos") as string) : [],
      aiHqReviewConsent: formData.get("aiHqReviewConsent") === "true",
      website: (formData.get("website") as string) || undefined, // Honeypot
      affiliateCode: (formData.get("affiliateCode") as string) || undefined, // Affiliate tracking
    };

    // Check honeypot
    if (rawData.website && rawData.website.trim() !== "") {
      console.warn(`[submitLead:${requestId}] Honeypot triggered`);
      return {
        success: false,
        error: "Spam detected",
        blocked: true,
        reason: "honeypot",
      };
    }

    // Rate limiting
    if (!checkRateLimit(ip)) {
      console.warn(`[submitLead:${requestId}] Rate limit exceeded for IP: ${ip}`);
      return {
        success: false,
        error: "Too many requests. Please try again later.",
        blocked: true,
        reason: "rate_limit",
      };
    }

    // Validate input
    const validation = leadSchema.safeParse(rawData);
    if (!validation.success) {
      const firstError = validation.error.issues[0];
      const fieldErrors = validation.error.issues.reduce((acc, issue) => {
        const field = issue.path[0];
        if (field) acc[field as string] = issue.message;
        return acc;
      }, {} as Record<string, string>);
      
      console.error(`[submitLead:${requestId}] Validation failed:`, {
        firstError,
        allErrors: validation.error.issues,
        fieldErrors,
        rawData: {
          title: rawData.title,
          projectType: rawData.projectType,
          postalCode: rawData.postalCode,
          descriptionLength: rawData.description?.length || 0,
        }
      });
      
      return {
        success: false,
        error: firstError?.message || "Validation failed. Please check your input.",
        code: 'VALIDATION_ERROR',
        fieldErrors,
        blocked: true,
        reason: "validation",
        requestId,
      };
    }

    const data = validation.data;
    if (data.aiHqReviewConsent && !isAiHqReviewConsentEnabled()) {
      return {
        success: false,
        error: "AI HQ project review consent is not currently available.",
        code: "AI_HQ_REVIEW_DISABLED",
        requestId,
      };
    }
    if (
      data.aiHqReviewConsent &&
      !getAiHqReviewRegion(data.city, data.province)
    ) {
      return {
        success: false,
        error: "AI HQ review is currently available only for Durham Region and Greater Toronto Area projects.",
        code: "AI_HQ_REVIEW_AREA_UNAVAILABLE",
        requestId,
      };
    }

    // Generate estimate
    const estimate = generateEstimate(
      data.projectType,
      data.description,
      data.postalCode,
    );
    
    // Use provided budget if available and valid, otherwise use generated estimate
    const finalBudget = data.budget && data.budget.trim() !== "" ? data.budget : estimate;

    // Handle affiliate tracking
    let affiliateId: string | null = null;
    if (rawData.affiliateCode) {
      try {
        const affiliate = await prisma.affiliate.findUnique({
          where: { referralCode: rawData.affiliateCode },
        });

        if (affiliate) {
          affiliateId = affiliate.id;

          // Create referral
          await prisma.referral.create({
            data: {
              affiliateId: affiliate.id,
              visitorIp: ip,
              userAgent: userAgent?.slice(0, 100),
            },
          });
          console.log(`[submitLead:${requestId}] Affiliate tracked: ${affiliateId}`);
        }
      } catch (affiliateError) {
        console.error(`[submitLead:${requestId}] Affiliate tracking error:`, affiliateError);
        // Don't fail the request if affiliate tracking fails
      }
    }

    // Get authenticated user ID from Clerk
    const { userId } = await auth();
    
    if (!userId) {
      console.error(`[submitLead:${requestId}] User not authenticated - Clerk session missing`);
      return {
        success: false,
        error: "Your session has expired. Please refresh the page and sign in again.",
        code: 'SESSION_EXPIRED',
        blocked: true,
        reason: "authentication",
        requestId,
      };
    }

    console.log(`[submitLead:${requestId}] Authenticated user: ${userId}`);

    // Verify user exists in database, create if not
    // Try clerkUserId first (webhook-created users), then id directly
    // (/api/user/role creates users with id: clerkUserId and no clerkUserId field)
    let user = await prisma.user.findUnique({
      where: { clerkUserId: userId },
      select: { role: true, id: true, email: true, name: true }
    });

    if (!user) {
      // Fallback: user created by /api/user/role stores Clerk ID as primary id
      user = await prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, id: true, email: true, name: true }
      });
      if (user) {
        console.log(`[submitLead:${requestId}] Found user by id fallback: ${userId}`);
      }
    }

    if (!user) {
      console.log(`[submitLead:${requestId}] User not found in database, creating user: ${userId}`);
      
      // Get user info from Clerk
      const client = await clerkClient();
      let clerkUser;
      try {
        clerkUser = await client.users.getUser(userId);
      } catch (clerkError) {
        console.error(`[submitLead:${requestId}] Failed to fetch Clerk user:`, clerkError);
        return {
          success: false,
          error: "Authentication error. Please sign out and sign back in.",
          code: 'CLERK_ERROR',
          requestId,
        };
      }
      
      const primaryEmail = clerkUser.emailAddresses.find(e => e.id === clerkUser.primaryEmailAddressId);
      const email = primaryEmail?.emailAddress || clerkUser.emailAddresses[0]?.emailAddress;
      
      if (!email) {
        console.error(`[submitLead:${requestId}] No email found for Clerk user`);
        return {
          success: false,
          error: "Your account is missing an email address. Please add an email and try again.",
          code: 'NO_EMAIL',
          requestId,
        };
      }
      
      const name = `${clerkUser.firstName || ''} ${clerkUser.lastName || ''}`.trim() || clerkUser.username || 'User';
      
      console.log(`[submitLead:${requestId}] Creating user with email: ${email}`);
      
      // Try upsert first
      try {
        user = await prisma.user.upsert({
          where: { clerkUserId: userId },
          update: { email, name },
          create: {
            clerkUserId: userId,
            email,
            name,
            role: 'homeowner',
          },
          select: { role: true, id: true, email: true, name: true }
        });
        console.log(`[submitLead:${requestId}] User created: ${user.id}`);
      } catch (upsertError: any) {
        console.error(`[submitLead:${requestId}] Upsert failed, trying to find existing user:`, upsertError?.message);
        
        // Maybe user was just created by webhook, try to find them
        user = await prisma.user.findUnique({
          where: { clerkUserId: userId },
          select: { role: true, id: true, email: true, name: true }
        });
        
        if (!user) {
          // Last resort - try finding by email
          user = await prisma.user.findUnique({
            where: { email },
            select: { role: true, id: true, email: true, name: true }
          });
          
          if (user) {
            console.log(`[submitLead:${requestId}] Found user by email, updating clerkUserId`);
            // Update the user's clerkUserId
            user = await prisma.user.update({
              where: { email },
              data: { clerkUserId: userId },
              select: { role: true, id: true, email: true, name: true }
            });
          }
        }
        
        if (!user) {
          console.error(`[submitLead:${requestId}] All user creation attempts failed`);
          return {
            success: false,
            error: "Unable to create your account. Please contact support.",
            code: 'USER_CREATION_FAILED',
            requestId,
          };
        }
      }
    }

    if (user.role !== 'homeowner') {
      console.error(`[submitLead:${requestId}] User is not a homeowner: ${user.role}`);
      return {
        success: false,
        error: "Only homeowners can create project leads. Please switch to a homeowner account.",
        blocked: true,
        reason: "invalid_role",
      };
    }

    if (!privatePhotosBelongTo(data.photos, user.id)) {
      return {
        success: false,
        error: "Photos must belong to this homeowner.",
        blocked: true,
        reason: "invalid_photo_ownership",
        requestId,
      };
    }
    if (
      data.photos.length > 0 &&
      formData.get("approvePhotosForPublication") !== "true"
    ) {
      return {
        success: false,
        error: "Please approve sharing these photos before posting.",
        blocked: true,
        reason: "photo_publication_not_approved",
        requestId,
      };
    }

    console.log(`[submitLead:${requestId}] Creating lead for user: ${user.id}`);
    console.log(`CREATED JOB homeownerId: ${user.id} (clerkUserId: ${userId})`);

    // Save lead to database
    let lead;
    try {
      lead = await prisma.lead.create({
        data: {
          title: data.title,
          city: data.city,
          province: data.province,
          zipCode: data.postalCode || null,
          category: data.projectType,
          description: data.description,
          budget: finalBudget,
          photos: JSON.stringify(data.photos || []),
          homeownerId: user.id,
          status: "open",
          published: true,
          ...createAiHqReviewConsentData(data.aiHqReviewConsent),
        },
      });
      
      console.log(`[submitLead:${requestId}] Lead created successfully: ${lead.id}`);
    } catch (dbError) {
      console.error(`[submitLead:${requestId}] Database error creating lead:`, {
        error: dbError,
        errorName: dbError instanceof Error ? dbError.name : 'Unknown',
        errorMessage: dbError instanceof Error ? dbError.message : String(dbError),
        stack: dbError instanceof Error ? dbError.stack : undefined,
        leadData: {
          title: data.title,
          category: data.projectType,
          zipCode: data.postalCode,
          homeownerId: user.id,
        }
      });
      
      // Provide specific error messages
      if (dbError instanceof Error) {
        // Check for specific Prisma errors
        if (dbError.message.includes('Unique constraint')) {
          return {
            success: false,
            error: "A lead with these details already exists. Please modify your submission.",
            code: 'DUPLICATE_LEAD',
            requestId,
          };
        }
        if (dbError.message.includes('Foreign key constraint')) {
          return {
            success: false,
            error: "User account validation error. Please sign out and sign back in, then try again.",
            code: 'FK_CONSTRAINT',
            requestId,
          };
        }
        if (dbError.message.includes('Invalid') || dbError.message.includes('validation')) {
          return {
            success: false,
            error: `Validation error: ${dbError.message}`,
            code: 'VALIDATION_ERROR',
            requestId,
          };
        }
        if (dbError.message.includes('connect') || dbError.message.includes('timeout')) {
          return {
            success: false,
            error: "Database connection error. Please try again in a moment.",
            code: 'DB_CONNECTION',
            requestId,
          };
        }
      }
      
      return {
        success: false,
        error: "Unable to save your project. Please try again or contact support with request ID: " + requestId,
        code: 'DB_ERROR',
        requestId,
      };
    }

    // Create an AIEstimate record linked to this lead so it shows in the user's estimates history
    try {
      // Parse budget string to extract min/max (e.g. "$5,000 - $10,000" or "$5,000")
      const cleanBudget = finalBudget.replace(/\$/g, '').replace(/,/g, '');
      const budgetParts = cleanBudget.split(/\s*[-–]\s*/);
      const minCost = parseFloat(budgetParts[0] ?? '0') || 0;
      const maxCost = parseFloat(budgetParts[1] ?? budgetParts[0] ?? '0') || minCost;

      await prisma.aIEstimate.create({
        data: {
          homeownerId: user.id,
          description: data.description,
          minCost,
          maxCost,
          confidence: 0.75,
          aiPowered: false,
          enhancedDescription: data.title,
          factors: JSON.stringify([data.projectType]),
          hasVoice: false,
          imageCount: (data.photos || []).length,
          images: JSON.stringify(data.photos || []),
          status: 'posted',
          isPublic: true,
          leadId: lead.id,
        },
      });
      console.log(`[submitLead:${requestId}] AIEstimate record created for lead: ${lead.id}`);
    } catch (estimateError) {
      console.error(`[submitLead:${requestId}] AIEstimate creation error:`, estimateError);
      // Don't fail lead creation if estimate record fails
    }

    // Connect referral to lead if affiliate exists
    if (affiliateId && lead) {
      try {
        await prisma.referral.updateMany({
          where: {
            affiliateId: affiliateId,
            leadId: null,
          },
          data: {
            leadId: lead.id,
          },
        });
      } catch (referralError) {
        console.error(`[submitLead:${requestId}] Referral update error:`, referralError);
        // Don't fail the request if referral update fails
      }
    }

    // Send admin notification email (goes to quotexbert@gmail.com — intentional admin inbox)
    // IMPORTANT: use finalBudget (the canonical saved lead budget), NOT the local hash-based
    // `estimate` variable, which was generating a random divergent value.
    const resolvedCity = data.city || postalCodeToCity(data.postalCode);
    try {
      await sendLeadEmail({
        postalCode: data.postalCode,
        projectType: data.projectType,
        description: data.description,
        estimate: finalBudget,
        source: rawData.affiliateCode ? "affiliate" : "web",
        city: resolvedCity,
        title: data.title,
        homeownerName: user.name ?? null,
        homeownerEmail: user.email ?? null,
        leadId: lead.id,
      });
      console.log(`[submitLead:${requestId}] Admin notification email sent to quotexbert@gmail.com`);
    } catch (emailError) {
      console.error(`[submitLead:${requestId}] Admin email notification error:`, emailError);
      // Don't fail the request if email fails
    }

    // Notify all active contractors about the new job
    try {
      await NotificationService.notifyAllContractors({
        leadId: lead.id,
        title: data.title,
        description: data.description,
        budget: null, // budget is a string range; pass null to avoid type mismatch
        city: resolvedCity || undefined,
        province: data.province || undefined,
        category: data.projectType,
        createdAt: lead.createdAt.toISOString(),
        isSeeded: lead.isSeeded,
      });
      console.log(`[submitLead:${requestId}] Contractor notifications sent`);
    } catch (notificationError) {
      console.error(`[submitLead:${requestId}] Contractor notification error:`, notificationError);
      // Don't fail lead creation if notifications fail
    }

    // Send homeowner job-posted confirmation email
    if (user.email) {
      try {
        await sendJobPostedEmail({
          homeowner: { id: user.id, email: user.email, name: user.name },
          job: {
            id: lead.id,
            title: data.title,
            category: data.projectType,
            city: data.city || resolvedCity || undefined,
            province: data.province || undefined,
            zipCode: data.postalCode || undefined,
          },
        });
        console.log(`[submitLead:${requestId}] Job-posted confirmation email sent to ${user.email}`);
      } catch (jobEmailError) {
        console.error(`[submitLead:${requestId}] Job-posted email error (non-fatal):`, jobEmailError);
      }
    }

    return {
      success: true,
      estimate,
      leadId: lead.id,
      message: "Your project has been posted successfully! Contractors will be notified.",
      requestId,
    };
  } catch (error) {
    console.error(`[submitLead:${requestId}] Unexpected error:`, {
      error,
      errorName: error instanceof Error ? error.name : 'Unknown',
      errorMessage: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    
    // Provide helpful error messages
    if (error instanceof Error) {
      if (error.message.includes('User') || error.message.includes('authentication')) {
        return {
          success: false,
          error: "Authentication error. Please sign out and sign back in.",
          code: 'AUTH_ERROR',
          requestId,
        };
      }
      if (error.message.includes('network') || error.message.includes('fetch')) {
        return {
          success: false,
          error: "Network error. Please check your connection and try again.",
          code: 'NETWORK_ERROR',
          requestId,
        };
      }
      if (error.message.includes('timeout')) {
        return {
          success: false,
          error: "Request timed out. Please try again.",
          code: 'TIMEOUT',
          requestId,
        };
      }
      
      return {
        success: false,
        error: `Failed to create lead: ${error.message}`,
        code: 'UNKNOWN_ERROR',
        requestId,
      };
    }
    
    return {
      success: false,
      error: "An unexpected error occurred. Please contact support with request ID: " + requestId,
      code: 'UNKNOWN_ERROR',
      requestId,
    };
  }
}
