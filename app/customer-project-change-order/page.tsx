import type { Metadata } from "next";
import CustomerProjectChangeOrderReview from "@/components/customer/CustomerProjectChangeOrderReview";

export const metadata: Metadata = {
  title: "Review project change request",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function CustomerProjectChangeOrderPage() {
  return <CustomerProjectChangeOrderReview />;
}
