import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveAuthUser } from '@/lib/server-auth';
import { SIMPLE_CATEGORIES, CATEGORY_TO_SIMPLE, normalizeCategory } from '@/lib/categories';
import {
  deleteUnreferencedPrivatePhotos,
  privatePhotosBelongTo,
} from '@/lib/private-photo-records';
import { privatePhotoPath } from '@/lib/upload';
import {
  homeownerLeadVisibilityWhere,
  isMarketplaceTestLead,
  marketplaceTestJobTitle,
} from '@/lib/marketplace-test-isolation';

export const dynamic = "force-dynamic";

const EDITABLE_STATUSES = new Set(['draft', 'open', 'reviewing']);
const SAFE_ASSIGNED_FIELDS = new Set(['photos']);
const PHOTO_ONLY_STATUSES = new Set(['assigned', 'in_progress']);

function cleanText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function parsePhotoList(value: unknown): string[] {
  const raw = typeof value === 'string' ? (() => {
    try {
      return JSON.parse(value);
    } catch {
      return [];
    }
  })() : value;

  return Array.isArray(raw)
    ? raw.filter((photo): photo is string =>
        typeof photo === 'string' &&
        (/^https?:\/\//i.test(photo) || privatePhotoPath(photo) !== null)
      ).slice(0, 10)
    : [];
}

function importantFieldsChanged(previous: Record<string, unknown>, next: Record<string, unknown>): boolean {
  return ['title', 'description', 'category', 'budget', 'city', 'province', 'zipCode'].some((field) =>
    typeof next[field] !== 'undefined' && String(previous[field] ?? '') !== String(next[field] ?? '')
  );
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await resolveAuthUser();
    if ('error' in authResult) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }
    const resolvedParams = await params;

    const job = await prisma.lead.findFirst({
      where: {
        id: resolvedParams.id,
        homeownerId: authResult.user.dbUserId,
        ...homeownerLeadVisibilityWhere(authResult.user.dbUserId),
      },
      include: {
        applications: {
          include: {
            contractor: {
              include: {
                contractorProfile: true
              }
            }
          }
        }
      }
    });

    if (!job) {
      return NextResponse.json({ error: 'Job not found' }, { status: 404 });
    }

    return NextResponse.json({
      ...job,
      photos: parsePhotoList(job.photos),
      canEdit: EDITABLE_STATUSES.has(job.status) || PHOTO_ONLY_STATUSES.has(job.status),
      readOnly: job.status === 'completed' || job.status === 'closed',
    });
  } catch (error) {
    console.error('Error fetching job:', error);
    return NextResponse.json({ error: 'Failed to fetch job' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await resolveAuthUser();
    if ('error' in authResult) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }

    const resolvedParams = await params;

    // Verify the job belongs to this homeowner
    const job = await prisma.lead.findFirst({
      where: {
        id: resolvedParams.id,
        homeownerId: authResult.user.dbUserId,
        ...homeownerLeadVisibilityWhere(authResult.user.dbUserId),
      },
    });

    if (!job) {
      return NextResponse.json({ error: 'Job not found or you do not have permission to delete it' }, { status: 404 });
    }
    if (isMarketplaceTestLead(job)) {
      return NextResponse.json(
        { error: 'Test records are retained until cleanup is explicitly approved.' },
        { status: 409 },
      );
    }

    // Delete the job (applications will be deleted automatically via cascade)
    await prisma.lead.delete({
      where: {
        id: resolvedParams.id
      }
    });
    await deleteUnreferencedPrivatePhotos(parsePhotoList(job.photos));

    return NextResponse.json({ message: 'Job deleted successfully' });
  } catch (error) {
    console.error('Error deleting job:', error);
    return NextResponse.json({ error: 'Failed to delete job' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await resolveAuthUser();
    if ('error' in authResult) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }

    const resolvedParams = await params;
    const body = await request.json();

    // Verify the job belongs to this homeowner
    const job = await prisma.lead.findFirst({
      where: {
        id: resolvedParams.id,
        homeownerId: authResult.user.dbUserId,
        ...homeownerLeadVisibilityWhere(authResult.user.dbUserId),
      },
      include: {
        applications: { select: { contractorId: true, status: true } },
        aiEstimate: { select: { id: true } },
      },
    });

    if (!job) {
      return NextResponse.json({ error: 'Job not found or you do not have permission to edit it' }, { status: 404 });
    }
    if (isMarketplaceTestLead(job) && typeof body.photos !== 'undefined') {
      return NextResponse.json(
        { error: 'Test job photos are retained until cleanup is explicitly approved.' },
        { status: 409 },
      );
    }

    if (job.status === 'completed' || job.status === 'closed') {
      return NextResponse.json({ error: 'Completed jobs are read only' }, { status: 409 });
    }

    const changedKeys = Object.keys(body).filter((key) => key !== 'homeownerId' && key !== 'confirmPhotoSharing' && key !== 'expectedPhotos');
    if (PHOTO_ONLY_STATUSES.has(job.status) && changedKeys.some((key) => !SAFE_ASSIGNED_FIELDS.has(key))) {
      return NextResponse.json({ error: 'A selected contractor is attached to this job. Only photos can be updated.' }, { status: 409 });
    }
    if (job.status === 'in_progress' && typeof body.photos !== 'undefined' && body.confirmPhotoSharing !== true) {
      return NextResponse.json({ error: 'Confirm that job photos may be visible to contractors with access before saving.' }, { status: 400 });
    }
    if (PHOTO_ONLY_STATUSES.has(job.status) && typeof body.photos !== 'undefined' &&
        (job.status === 'in_progress' || typeof body.expectedPhotos !== 'undefined')) {
      if (!Array.isArray(body.expectedPhotos) || body.expectedPhotos.length > 10 ||
          !body.expectedPhotos.every((photo: unknown) => typeof photo === 'string')) {
        return NextResponse.json({ error: 'Reload the job before updating its photos.' }, { status: 400 });
      }
      if (JSON.stringify(body.expectedPhotos) !== JSON.stringify(parsePhotoList(job.photos))) {
        return NextResponse.json({ error: 'The job photos changed. Reload and review them before trying again.' }, { status: 409 });
      }
    }

    if (!EDITABLE_STATUSES.has(job.status) && !PHOTO_ONLY_STATUSES.has(job.status)) {
      return NextResponse.json({ error: 'This job cannot be edited in its current state' }, { status: 409 });
    }

    const updateData: Record<string, any> = {};
    const nextTitle = cleanText(body.title, 120);
    const nextDescription = cleanText(body.description, 3000);
    const nextCategory = cleanText(body.category, 120);
    const nextBudget = cleanText(body.budget, 100); // Treat budget as a simple string
    const nextCity = cleanText(body.city, 100);
    const nextProvince = cleanText(body.province, 50);
    const nextZipCode = cleanText(body.zipCode, 20)?.toUpperCase();

    if (typeof body.title !== 'undefined') {
      updateData.title = marketplaceTestJobTitle(
        nextTitle ?? job.title,
        isMarketplaceTestLead(job),
      );
    }
    if (typeof body.description !== 'undefined') updateData.description = nextDescription ?? job.description;
    if (typeof body.category !== 'undefined') {
      const rawCategory = nextCategory ?? '';
      // Accept the canonical simple names (what the dropdown now sends) or a
      // recognized legacy/detailed alias — reject anything else with a clean
      // error rather than silently guessing via the freeform keyword fallback.
      const isKnownCategory = (SIMPLE_CATEGORIES as readonly string[]).some((c) => c.toLowerCase() === rawCategory.toLowerCase())
        || Object.keys(CATEGORY_TO_SIMPLE).some((k) => k.toLowerCase() === rawCategory.toLowerCase());
      if (!rawCategory || !isKnownCategory) {
        return NextResponse.json({ error: 'Please select a valid project category.' }, { status: 400 });
      }
      updateData.category = normalizeCategory(rawCategory);
    }
    if (typeof body.budget !== 'undefined') updateData.budget = nextBudget ?? job.budget;
    if (typeof body.city !== 'undefined') updateData.city = nextCity ?? job.city;
    if (typeof body.province !== 'undefined') updateData.province = nextProvince ?? job.province;
    if (typeof body.zipCode !== 'undefined') updateData.zipCode = nextZipCode ?? job.zipCode;
    const nextPhotos =
      typeof body.photos !== 'undefined' ? parsePhotoList(body.photos) : null;
    if (
      nextPhotos &&
      !privatePhotosBelongTo(nextPhotos, authResult.user.dbUserId)
    ) {
      return NextResponse.json(
        { error: 'Photos must belong to this homeowner' },
        { status: 400 },
      );
    }
    if (nextPhotos) updateData.photos = JSON.stringify(nextPhotos);

    const shouldNotifyApplicants = importantFieldsChanged(job, updateData) && job.applications.length > 0;

    // Update the job
    const updated = await prisma.lead.updateMany({
      where: {
        id: resolvedParams.id,
        homeownerId: authResult.user.dbUserId,
        status: job.status,
        photos: job.photos,
        ...homeownerLeadVisibilityWhere(authResult.user.dbUserId),
      }, data: updateData,
    });
    if (updated.count !== 1) {
      return NextResponse.json({ error: 'The job changed while saving. Reload and review it before trying again.' }, { status: 409 });
    }
    const updatedJob = await prisma.lead.findFirst({
      where: { id: resolvedParams.id, homeownerId: authResult.user.dbUserId, ...homeownerLeadVisibilityWhere(authResult.user.dbUserId) },
      include: {
        applications: true,
        aiEstimate: { select: { id: true } },
      },
    });
    if (!updatedJob) return NextResponse.json({ error: 'Job updated but could not be reloaded. Refresh before trying again.' }, { status: 409 });
    if (nextPhotos) {
      const retainedPhotos = new Set(nextPhotos);
      await deleteUnreferencedPrivatePhotos(
        parsePhotoList(job.photos).filter((photo) => !retainedPhotos.has(photo)),
      );
    }

    if (shouldNotifyApplicants) {
      const pendingApplicantIds = Array.from(new Set(
        job.applications
          .filter((application) => application.status === 'pending')
          .map((application) => application.contractorId)
      ));

      if (pendingApplicantIds.length > 0) {
        const alreadyNotified = await prisma.notification.findMany({
          where: {
            userId: { in: pendingApplicantIds },
            relatedId: job.id,
            relatedType: 'job',
            type: 'job_updated',
          },
          select: { userId: true },
        });
        const notifiedIds = new Set(alreadyNotified.map((notification) => notification.userId));
        const recipients = pendingApplicantIds.filter((contractorId) => !notifiedIds.has(contractorId));

        if (recipients.length > 0) {
          await prisma.notification.createMany({
            data: recipients.map((contractorId) => ({
              userId: contractorId,
              type: 'job_updated',
              title: 'Project details updated',
              message: `The homeowner updated "${updatedJob.title}". Review the latest details before quoting.`,
              relatedId: job.id,
              relatedType: 'job',
              payload: { jobId: job.id },
              read: false,
            })),
          });
        }
      }
    }

    return NextResponse.json({ ...updatedJob, photos: parsePhotoList(updatedJob.photos) });
  } catch (error) {
    console.error('Error updating job:', error);
    return NextResponse.json({ error: 'Failed to update job' }, { status: 500 });
  }
}