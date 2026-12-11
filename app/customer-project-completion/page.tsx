import type { Metadata } from "next";
import CustomerProjectCompletion from "@/components/contractor/CustomerProjectCompletion";

export const metadata: Metadata = {
  title: "Confirm Project Completion",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default function CustomerProjectCompletionPage() {
  return <CustomerProjectCompletion />;
}
