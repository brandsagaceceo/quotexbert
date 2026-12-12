import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { isVoiceAdminStorageAvailable } from "@/lib/voice-receptionist/admin-settings";
import ReceptionistSandbox from "./sandbox";
import ReceptionistStorageSettings from "./storage-settings";

export const dynamic = "force-dynamic";

export default async function VoiceReceptionistPage() {
  if (
    process.env.VERCEL_ENV === "production" ||
    (!process.env.VERCEL_ENV && process.env.NODE_ENV === "production")
  ) notFound();
  if (!(await resolveSeoAdmin())) redirect("/");

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10">
      <Link href="/admin" className="text-sm font-semibold text-brand hover:underline">
        Admin dashboard
      </Link>
      <header>
        <h1 className="text-3xl font-bold text-slate-900">Voice receptionist preparation</h1>
        <p className="mt-2 text-slate-700">
          Preview only. No telephone, audio, AI provider or notification service
          is connected. Use fictional examples only.
        </p>
      </header>
      {isVoiceAdminStorageAvailable() && <ReceptionistStorageSettings />}
      <ReceptionistSandbox />
    </main>
  );
}
