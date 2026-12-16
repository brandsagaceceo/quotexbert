import type { ReactNode } from "react";
import FeedExitButton from "@/components/FeedExitButton";

export default function FeedLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="bg-[#fffafc] px-4 pt-3 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          <FeedExitButton />
        </div>
      </div>
      {children}
    </>
  );
}
