"use client";

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { CheckCircle2, Clock, MapPin, DollarSign, MessageCircle, AlertCircle, Phone } from 'lucide-react';
import { JobAppointments } from '@/components/JobAppointments';
import SharedProjectMilestones from '@/components/SharedProjectMilestones';
import JobChangeOrders from '@/components/JobChangeOrders';
import JobProgressPhotos from '@/components/JobProgressPhotos';

interface AcceptedJob {
  id: string;
  title: string;
  description: string;
  budget: string;
  location: string;
  status: string;
  acceptedAt: string;
  homeownerName: string;
  homeownerEmail: string;
  homeownerPhone?: string | null;
  homeownerId: string;
  category: string;
  deadline?: string;
}

const ACTIVE_JOB_STATUSES = new Set(['accepted', 'quoted', 'selected', 'in_progress']);

export default function AcceptedJobsList({
  contractorId,
  highlightJobId,
}: {
  contractorId: string;
  highlightJobId?: string | null;
}) {
  const [jobs, setJobs] = useState<AcceptedJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'completed'>('all');
  const [sharedJobId, setSharedJobId] = useState<string | null>(null);
  const [changeOrderJobId, setChangeOrderJobId] = useState<string | null>(null);
  const [photoJobId, setPhotoJobId] = useState<string | null>(null);

  useEffect(() => {
    fetchAcceptedJobs();
  }, [contractorId]);

  useEffect(() => {
    if (!highlightJobId || loading) return;
    const element = document.getElementById(`accepted-job-${highlightJobId}`);
    if (!element) return;
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    element.classList.add('ring-4', 'ring-rose-500', 'ring-offset-2');
    const timeout = window.setTimeout(
      () => element.classList.remove('ring-4', 'ring-rose-500', 'ring-offset-2'),
      4000,
    );
    return () => window.clearTimeout(timeout);
  }, [highlightJobId, jobs, loading]);

  const fetchAcceptedJobs = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const response = await fetch(`/api/contractor/accepted-jobs?contractorId=${encodeURIComponent(contractorId)}`);
      if (!response.ok) throw new Error('Could not load accepted jobs.');
      const data = await response.json();
      if (!Array.isArray(data.jobs)) throw new Error('Invalid accepted jobs response.');
      setJobs(data.jobs);
    } catch (error) {
      console.error('Error fetching accepted jobs:', error);
      setLoadError('Could not load accepted jobs. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status: string) => {
    const styles = {
      accepted: 'bg-rose-100 text-rose-900 border-rose-200',
      quoted: 'bg-rose-100 text-rose-900 border-rose-200',
      selected: 'bg-rose-100 text-rose-900 border-rose-200',
      in_progress: 'bg-yellow-100 text-yellow-700 border-yellow-200',
      completed: 'bg-green-100 text-green-700 border-green-200',
      cancelled: 'bg-red-100 text-red-700 border-red-200',
    };

    const icons = {
      accepted: <Clock className="h-4 w-4" />,
      quoted: <Clock className="h-4 w-4" />,
      selected: <CheckCircle2 className="h-4 w-4" />,
      in_progress: <AlertCircle className="h-4 w-4" />,
      completed: <CheckCircle2 className="h-4 w-4" />,
      cancelled: <AlertCircle className="h-4 w-4" />,
    };

    const label = status.replace('_', ' ');

    return (
      <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border leading-none shrink-0 whitespace-nowrap ${styles[status as keyof typeof styles] || 'bg-gray-100 text-gray-700 border-gray-200'}`}>
        {icons[status as keyof typeof icons]}
        {label.toUpperCase()}
      </span>
    );
  };

  const filteredJobs = jobs.filter(job => {
    if (filter === 'all') return true;
    if (filter === 'active') return ACTIVE_JOB_STATUSES.has(job.status);
    if (filter === 'completed') return job.status === 'completed';
    return true;
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-rose-600 border-t-transparent"></div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        <p>{loadError}</p>
        <button type="button" onClick={fetchAcceptedJobs} className="mt-2 font-semibold underline">
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Filter Buttons */}
      <div className="flex flex-wrap gap-3">
        <button
          onClick={() => setFilter('all')}
          className={`px-4 py-2 rounded-lg font-semibold text-sm transition-all ${
            filter === 'all' 
              ? 'bg-brand text-white shadow-lg'
              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
          }`}
        >
          All ({jobs.length})
        </button>
        <button
          onClick={() => setFilter('active')}
          className={`px-4 py-2 rounded-lg font-semibold text-sm transition-all ${
            filter === 'active' 
              ? 'bg-brand text-white shadow-lg'
              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
          }`}
        >
          Active ({jobs.filter(j => ACTIVE_JOB_STATUSES.has(j.status)).length})
        </button>
        <button
          onClick={() => setFilter('completed')}
          className={`px-4 py-2 rounded-lg font-semibold text-sm transition-all ${
            filter === 'completed' 
              ? 'bg-brand text-white shadow-lg'
              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
          }`}
        >
          Completed ({jobs.filter(j => j.status === 'completed').length})
        </button>
      </div>

      {/* Jobs List */}
      {filteredJobs.length === 0 ? (
        <div className="text-center py-12 bg-gray-50 rounded-xl border-2 border-dashed border-gray-200">
          <div className="text-5xl mb-4">📋</div>
          <h3 className="text-xl font-bold text-gray-900 mb-2">No Jobs Yet</h3>
          <p className="text-gray-600 mb-4">
            {filter === 'all' 
              ? "You haven't accepted any jobs yet. Browse available jobs to get started!" 
              : `No ${filter} jobs found.`}
          </p>
          {filter === 'all' && (
            <Link 
              href="/contractor/jobs"
              className="inline-block bg-brand text-white px-6 py-3 rounded-xl font-semibold hover:shadow-lg transition-all"
            >
              Browse Jobs
            </Link>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredJobs.map((job) => (
            <div id={`accepted-job-${job.id}`} key={job.id} className="bg-white border-2 border-gray-200 rounded-xl p-6 hover:shadow-lg transition-all hover:border-rose-300">
              <div className="flex justify-between items-start mb-4">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <h3 className="text-xl font-bold text-gray-900">{job.title}</h3>
                    {getStatusBadge(job.status)}
                  </div>
                  <p className="text-gray-600 mb-3">{job.description}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                <div className="flex items-center gap-2 text-gray-700">
                  <DollarSign className="h-5 w-5 text-green-600" />
                  <div>
                    <div className="text-xs text-gray-500">Budget</div>
                    <div className="font-bold">{job.budget}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-gray-700">
                  <MapPin className="h-5 w-5 text-rose-600" />
                  <div>
                    <div className="text-xs text-gray-500">Location</div>
                    <div className="font-bold">{job.location}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-gray-700">
                  <Clock className="h-5 w-5 text-rose-700" />
                  <div>
                    <div className="text-xs text-gray-500">Accepted</div>
                    <div className="font-bold text-sm">{new Date(job.acceptedAt).toLocaleDateString()}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-gray-700">
                  <CheckCircle2 className="h-5 w-5 text-rose-700" />
                  <div>
                    <div className="text-xs text-gray-500">Category</div>
                    <div className="font-bold text-sm">{job.category}</div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-gray-200">
                <div className="space-y-2">
                  <div>
                    <div className="text-xs text-gray-500">Homeowner</div>
                    <div className="font-semibold text-gray-900">{job.homeownerName}</div>
                  </div>
                  {job.homeownerPhone && (
                    <div className="flex items-center gap-2 text-green-700 bg-green-50 px-3 py-1.5 rounded-lg border border-green-200">
                      <Phone className="h-4 w-4" />
                      <a href={`tel:${job.homeownerPhone}`} className="font-semibold hover:underline">
                        {job.homeownerPhone}
                      </a>
                    </div>
                  )}
                  {!job.homeownerPhone && (
                    <div className="text-xs text-amber-600 bg-amber-50 px-2 py-1 rounded border border-amber-200">
                      📞 Phone not provided by homeowner
                    </div>
                  )}
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  {job.homeownerPhone && (
                    <a
                      href={`tel:${job.homeownerPhone}`}
                      className="bg-green-600 text-white px-4 py-2 rounded-lg font-semibold hover:bg-green-700 transition-all flex items-center justify-center gap-2 whitespace-nowrap"
                    >
                      <Phone className="h-4 w-4" />
                      Call Now
                    </a>
                  )}
                  <Link
                    href={`/messages?leadId=${job.id}`}
                    className="bg-rose-700 text-white px-4 py-2 rounded-lg font-semibold hover:bg-rose-800 transition-all flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Message
                  </Link>
                </div>
              </div>

              {ACTIVE_JOB_STATUSES.has(job.status) && <JobAppointments jobId={job.id} />}
              <button type="button" className="mt-3 block text-sm font-semibold text-rose-700 underline"
                onClick={() => setPhotoJobId(photoJobId === job.id ? null : job.id)}>
                {photoJobId === job.id ? "Hide shared photos" : "View shared photos"}
              </button>
              {photoJobId === job.id && <JobProgressPhotos jobId={job.id} />}
              <button type="button" className="mt-3 block text-sm font-semibold text-rose-700 underline"
                onClick={() => setSharedJobId(sharedJobId === job.id ? null : job.id)}>
                {sharedJobId === job.id ? "Hide shared milestones" : "View shared milestones"}
              </button>
              {sharedJobId === job.id && <SharedProjectMilestones jobId={job.id} />}
              <button type="button" className="mt-3 block text-sm font-semibold text-rose-700 underline"
                onClick={() => setChangeOrderJobId(changeOrderJobId === job.id ? null : job.id)}>
                {changeOrderJobId === job.id ? "Hide change requests" : "View change requests"}
              </button>
              {changeOrderJobId === job.id && <JobChangeOrders jobId={job.id} />}
              <Link href={`/contractor/jobs/${encodeURIComponent(job.id)}/finances`} className="mt-3 inline-block text-sm font-semibold text-rose-700 underline">
                Private job finances (assigned jobs)
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
