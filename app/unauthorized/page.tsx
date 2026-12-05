import Link from "next/link";
import Logo from "@/components/Logo";

export default function UnauthorizedPage() {
  return (
    <div className="min-h-screen bg-neutral-50 flex items-center justify-center px-4">
      <div className="max-w-md w-full text-center">
        <div className="mb-8">
          <Logo size="lg" showText={false} className="mx-auto mb-4" />
          <h1 className="text-3xl font-bold text-neutral-900 mb-2">
            Access Denied
          </h1>
          <p className="text-neutral-600">
            You don't have permission to access this page.
          </p>
        </div>

        <div className="space-y-4">
          <Link
            href="/"
            className="block w-full bg-brand text-white px-4 py-2 rounded-lg font-medium hover:bg-brand-dark transition-colors"
          >
            Return Home
          </Link>

          <Link
            href="/dashboard"
            className="block w-full border border-neutral-300 text-neutral-700 px-4 py-2 rounded-lg font-medium hover:bg-neutral-50 transition-colors"
          >
            Go to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
