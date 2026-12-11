import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Confirm Project Milestone | QuoteXbert",
  robots: { index: false, follow: false },
};

export default function CustomerMilestoneConfirmationLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
