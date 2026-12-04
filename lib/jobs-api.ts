import { NextRequest, NextResponse } from "next/server";
import { getVisibleLeads } from "@/lib/subscription-access";
import { formatBudgetDisplay } from "@/lib/currency";
import { normalizeCategory } from "@/lib/categories";
import { resolveAuthUser } from "@/lib/server-auth";
import { prisma } from "@/lib/prisma";
import { getLeadCreditPricing } from "@/lib/lead-credit-policy";

type AuthResult = Awaited<ReturnType<typeof resolveAuthUser>>;

interface JobsRouteDeps {
  resolveAuthUserFn: () => Promise<AuthResult>;
  getVisibleLeadsFn: typeof getVisibleLeads;
  findActorFn: (dbUserId: string) => Promise<{ id: string; role: string | null; isActive: boolean } | null>;
}

function parseAcceptedContractors(value: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function createJobsGetHandler(overrides: Partial<JobsRouteDeps> = {}) {
  const deps: JobsRouteDeps = {
    resolveAuthUserFn: resolveAuthUser,
    getVisibleLeadsFn: getVisibleLeads,
    findActorFn: async (dbUserId: string) =>
      prisma.user.findUnique({
        where: { id: dbUserId },
        select: { id: true, role: true, isActive: true },
      }),
    ...overrides,
  };

  return async function GET(request: NextRequest) {
    try {
      const authResult = await deps.resolveAuthUserFn();
      if ('error' in authResult) {
        return NextResponse.json({ error: authResult.error }, { status: authResult.status });
      }

      const authenticatedContractorId = authResult.user.dbUserId;
      const actor = await deps.findActorFn(authenticatedContractorId);

      if (!actor) {
        return NextResponse.json({ error: 'Contractor record not found' }, { status: 404 });
      }

      if (actor.role !== 'contractor' || !actor.isActive) {
        return NextResponse.json({ error: 'Forbidden: contractor access required' }, { status: 403 });
      }

      const leads = await deps.getVisibleLeadsFn(authenticatedContractorId);

      const jobs = leads.map((lead: any) => {
        const hasAccess = Boolean(lead.hasAccess);
        const simpleCategory = normalizeCategory(lead.category || 'Handyman');
        const teaserLocation = lead.city || 'Your area';

        if (!hasAccess) {
          const creditPricing =
            lead.isVerified === true && lead.status === "open"
              ? getLeadCreditPricing({
                  category: lead.category || "",
                  createdAt: new Date(lead.createdAt),
                  isVerified: true,
                })
              : null;
          return {
            id: lead.id,
            title: `New ${simpleCategory} job available`,
            description: `A new ${simpleCategory} job is available in ${teaserLocation}. Get access through a matching subscription or an eligible credit unlock.`,
            category: lead.category || 'General',
            simpleCategory,
            budget: 'Budget hidden until access is granted',
            location: teaserLocation,
            status: lead.status || 'open',
            homeowner: null,
            photos: '[]',
            createdAt: lead.createdAt,
            hasAccess: false,
            isLocked: true,
            creditCost: creditPricing?.cost ?? null,
            creditDiscountPercent: creditPricing?.discountPercent ?? 0,
            city: null,
            zipCode: null,
            claimed: false,
            claimedBy: null,
            claimedAt: null,
            _count: {
              applications: lead._count?.applications || 0,
            },
          };
        }

        return {
          id: lead.id,
          title: lead.title || `${lead.category} Project`,
          description: lead.description || 'No description available',
          category: lead.category || 'General',
          simpleCategory,
          budget: formatBudgetDisplay(lead.budget),
          location: [lead.city, lead.province].filter(Boolean).join(", ") || lead.zipCode || 'Location TBD',
          status: lead.status || 'open',
          homeowner: lead.homeowner?.name || 'Anonymous',
          photos: lead.photos || '[]',
          createdAt: lead.createdAt,
          hasAccess: true,
          isLocked: false,
          city: lead.city || null,
          zipCode: lead.zipCode || null,
          claimed: lead.claimed,
          claimedBy: lead.claimedBy,
          claimedAt: lead.claimedAt,
          acceptedByCurrentContractor: parseAcceptedContractors(lead.acceptedContractors).includes(authenticatedContractorId),
          _count: {
            applications: lead._count?.applications || 0
          }
        };
      });

      return NextResponse.json({
        jobs,
        total: jobs.length,
        message: jobs.length === 0
          ? 'No jobs are available right now.'
          : 'Available jobs loaded. Locked jobs require a matching category subscription.'
      });
    } catch (error) {
      console.error('Contractor jobs API failed:', error);
      return NextResponse.json(
          { error: 'Failed to fetch jobs or configured lead-credit pricing.' },
          { status: 500 },
      );
    }
  };
}
