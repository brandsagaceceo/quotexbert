import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";
import { allowPreviewRequest } from "@/lib/preview-isolation";

const isProtectedRoute = createRouteMatcher([
  // Admin area — must be first so /admin is never publicly accessible
  "/admin(.*)",

  // Profile & user API (original)
  "/profile(.*)",
  "/api/user(.*)",

  // Contractor authenticated area.
  // NOTE: /contractor/[id]/portfolio is intentionally excluded (public portfolio view).
  "/contractor/dashboard(.*)",
  "/contractor/jobs(.*)",
  "/contractor/leads-map(.*)",
  "/contractor/portfolio(.*)",
  "/contractor/quotes(.*)",
  "/contractor/settings(.*)",
  "/contractor/subscriptions(.*)",
  "/contractor/subscription(.*)",

  // All homeowner routes require auth
  "/homeowner(.*)",

  // All new conversation routes require auth
  // NOTE: /messages(.*) is the legacy messaging system — kept protected but no new features go there.
  "/conversations(.*)",
  "/messages(.*)",
  "/dashboard",
  "/notifications(.*)",
  "/create-lead(.*)",
  "/project/(.*)",
]);

const withClerk = clerkMiddleware(async (auth, req) => {
  if (isProtectedRoute(req)) {
    // Construct absolute URL for redirect
    const signInUrl = new URL('/sign-in', req.url);
    await auth.protect({
      unauthenticatedUrl: signInUrl.toString(),
    });
  }
});

export default async function middleware(req: NextRequest, event: Parameters<typeof withClerk>[1]) {
  const allowed = await allowPreviewRequest({
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL: process.env.VERCEL,
    NODE_ENV: process.env.NODE_ENV,
    VERCEL_GIT_COMMIT_REF: process.env.VERCEL_GIT_COMMIT_REF,
    QUOTEXBERT_PREVIEW_ISOLATED: process.env.QUOTEXBERT_PREVIEW_ISOLATED,
    DATABASE_URL: process.env.DATABASE_URL,
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    OPENAI_PROJECT_ID: process.env.OPENAI_PROJECT_ID,
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL,
    PREVIEW_AI_BUDGET_VERIFIED: process.env.PREVIEW_AI_BUDGET_VERIFIED,
    PREVIEW_OPENAI_KEY_SHA256: process.env.PREVIEW_OPENAI_KEY_SHA256,
    PREVIEW_OPENAI_PROJECT_ID: process.env.PREVIEW_OPENAI_PROJECT_ID,
  }, req.nextUrl.pathname, req.method);
  if (!allowed) {
    console.warn("[PREVIEW] Request blocked by isolation policy:", req.nextUrl.pathname);
    return NextResponse.json({ error: "Preview operation unavailable until isolation is verified." }, { status: 503 });
  }
  if (req.nextUrl.pathname.startsWith("/api/auth")) return NextResponse.next();
  return withClerk(req, event);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
