import Link from "next/link";
import MarketingInquiryForm from "@/components/marketing/MarketingInquiryForm";
import MarketingCampaignDashboard from "@/components/marketing/MarketingCampaignDashboard";
import { marketingCampaignRecordsAvailable } from "@/lib/marketing/campaigns";
import {
  marketingImageUploadsEnabled,
  marketingIntakeEnabled,
  marketingRecordsAvailable,
} from "@/lib/marketing/inquiries";

export const dynamic = "force-dynamic";

export default function AdvertisePage() {
  const enabled = marketingIntakeEnabled();
  return (
    <main className="min-h-screen bg-[#fff9fb] px-4 py-12">
      <div className="mx-auto max-w-5xl">
        <p className="text-sm font-bold uppercase tracking-widest text-brand">
          QuoteXbert Marketing Centre
        </p>
        <h1 className="mt-3 max-w-3xl text-4xl font-black tracking-tight text-slate-950 sm:text-5xl">
          Advertise with QuoteXbert
        </h1>
        <p className="mt-5 max-w-3xl text-lg leading-8 text-slate-700">
          Explore tailored opportunities for tool manufacturers, suppliers,
          retailers, equipment rental companies, workwear brands and relevant
          local businesses.
        </p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            [
              "Job Board",
              "Relevant placements alongside renovation opportunities.",
            ],
            [
              "Inspiration Feed",
              "Clearly labelled promotions among renovation ideas.",
            ],
            [
              "Product guides",
              "Sponsored guides and approved affiliate recommendations.",
            ],
            [
              "Homepage",
              "Potential sponsorship placements for approved businesses.",
            ],
          ].map(([title, description]) => (
            <section
              key={title}
              className="rounded-2xl border border-rose-100 bg-white p-5 shadow-sm"
            >
              <h2 className="font-bold text-brand">{title}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                {description}
              </p>
            </section>
          ))}
        </div>
        <div className="mt-8 rounded-2xl border border-rose-100 bg-white p-6 text-sm leading-6 text-slate-700">
          <p>
            Advertising is separate from contractor subscriptions and lead
            credits. All campaigns and creative require administrator review. No
            prices or charges are established by submitting an inquiry.
          </p>
          <p className="mt-3">
            Direct-contact advertising is not offered to contractors competing
            for renovation work. Contractors may showcase completed work
            organically in the{" "}
            <Link className="font-semibold text-brand underline" href="/feed">
              Inspiration Feed
            </Link>
            .
          </p>
        </div>
        <section className="mt-8 rounded-2xl border border-rose-100 bg-white p-6 sm:p-8">
          <h2 className="text-2xl font-bold text-slate-950">
            Request a campaign
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Tell us about your business and intended audience. Submissions do
            not publish advertising or create a charge.
          </p>
          {!enabled && (
            <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
              Online campaign inquiries are not currently available. You can use
              our{" "}
              <Link
                className="font-semibold text-brand underline"
                href="/contact"
              >
                existing contact page
              </Link>{" "}
              to reach the team.
            </p>
          )}
          {marketingRecordsAvailable() && (
            <MarketingInquiryForm
              imagesEnabled={marketingImageUploadsEnabled()}
              intakeEnabled={enabled}
            />
          )}
          {marketingCampaignRecordsAvailable() && <MarketingCampaignDashboard />}
        </section>
      </div>
    </main>
  );
}
