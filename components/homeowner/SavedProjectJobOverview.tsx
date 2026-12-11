"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { JobAppointments } from "@/components/JobAppointments";
import JobChangeOrders from "@/components/JobChangeOrders";
import { z } from "zod";

const quotesSchema = z.array(z.object({
  id: z.string(), title: z.string(), totalCost: z.number(), status: z.string(),
  job: z.object({ id: z.string() }),
  contractor: z.object({ name: z.string().nullable(), contractorProfile: z.object({ companyName: z.string().nullable() }).nullable() }),
}));
type Quote = z.infer<typeof quotesSchema>[number];

export default function SavedProjectJobOverview({ jobId, jobStatus }: { jobId: string; jobStatus: string | null }) {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showChangeOrders, setShowChangeOrders] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch("/api/homeowner/quotes", { signal: controller.signal });
        const data: unknown = await response.json();
        if (!response.ok) throw new Error("Could not load quotes for this project.");
        const parsed = quotesSchema.safeParse(data);
        if (!parsed.success) throw new Error("The quotes response was invalid.");
        setQuotes(parsed.data.filter((quote) => quote.job.id === jobId));
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load quotes for this project.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    };
    void load();
    return () => controller.abort();
  }, [jobId]);

  return <section className="mt-4 border-t border-gray-200 pt-4" aria-label="Posted project activity">
    <h4 className="font-semibold text-gray-900">Posted project activity</h4>
    <p className="mt-1 text-sm text-gray-600">Quotes and appointments are linked to the posted job, not to your private timeline.</p>
    {jobStatus === "pending_completion" && <p className="mt-2 text-sm text-amber-800">The contractor marked this job complete. <Link className="font-semibold underline" href={`/homeowner/jobs/${encodeURIComponent(jobId)}`}>Review and confirm the work</Link>.</p>}
    {jobStatus === "completed" && <p className="mt-2 text-sm text-green-800">The homeowner has confirmed this job complete. <Link className="font-semibold underline" href={`/homeowner/jobs/${encodeURIComponent(jobId)}`}>View job</Link>.</p>}
    <h5 className="mt-3 text-sm font-semibold">Quotes</h5>
    {loading && <p className="text-sm">Loading quotes...</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {!loading && !error && (quotes.length ? <ul className="mt-2 space-y-2 text-sm">
      {quotes.map((quote) => <li key={quote.id} className="rounded border p-2">
        <Link className="font-semibold text-rose-700 underline" href={`/homeowner/quotes?quoteId=${encodeURIComponent(quote.id)}`}>{quote.title}</Link>
        <p>{quote.contractor.contractorProfile?.companyName || quote.contractor.name || "Contractor"} · {quote.status.replace(/_/g, " ")} · {new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(quote.totalCost)}</p>
      </li>)}
    </ul> : <p className="text-sm text-gray-600">No quotes received for this job.</p>)}
    <div className="mt-4">
      <p className="mb-2 text-sm text-gray-600">Appointments appear when scheduling is available for this job.</p>
      <JobAppointments jobId={jobId} />
    </div>
    <Link href={`/messages?leadId=${encodeURIComponent(jobId)}`} className="mt-3 inline-block text-sm font-semibold text-rose-700 underline">Open job messages</Link>
    <button type="button" className="mt-3 block text-sm font-semibold text-rose-700 underline" onClick={() => setShowChangeOrders((current) => !current)}>
      {showChangeOrders ? "Hide change requests" : "View change requests"}
    </button>
    {showChangeOrders && <JobChangeOrders jobId={jobId} />}
  </section>;
}
