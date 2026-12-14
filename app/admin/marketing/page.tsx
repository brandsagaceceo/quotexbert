import { marketingRecordsAvailable } from "@/lib/marketing/inquiries";
import MarketingInquiryAdmin from "@/components/marketing/MarketingInquiryAdmin";
import MarketingCampaignAdmin from "@/components/marketing/MarketingCampaignAdmin";
import { marketingCampaignRecordsAvailable } from "@/lib/marketing/campaigns";

export const dynamic = "force-dynamic";

export default function MarketingAdminPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <h1 className="text-3xl font-bold text-brand">Marketing inquiries</h1>
      <p className="mt-2 text-sm text-slate-600">
        Manually review business eligibility and record outreach. Campaign activation
        requires separate approval and does not send messages.
      </p>
      {marketingRecordsAvailable() ? (
        <MarketingInquiryAdmin />
      ) : (
        <p className="mt-6 rounded-xl bg-slate-100 p-4">
          Marketing inquiry intake is disabled.
        </p>
      )}
      {marketingCampaignRecordsAvailable() && <MarketingCampaignAdmin />}
    </main>
  );
}
