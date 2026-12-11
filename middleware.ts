import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { isInspirationFeedEnabled, isInspirationRoute } from "@/lib/inspiration/feature-flags";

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

const SENSITIVE_CUSTOMER_REVIEW_HEADER = "x-qx-sensitive-customer-review";

const authMiddleware = clerkMiddleware(async (auth, req) => {
  if (isProtectedRoute(req)) {
    // Construct absolute URL for redirect
    const signInUrl = new URL('/sign-in', req.url);
    signInUrl.searchParams.set(
      'redirect_url',
      `${signInUrl.origin}${req.nextUrl.pathname}${req.nextUrl.search}`,
    );
    await auth.protect({
      unauthenticatedUrl: signInUrl.toString(),
    });
  }
  const requestHeaders = new Headers(req.headers);
  const isSensitiveCustomerReview = req.nextUrl.pathname === "/customer-milestone-confirmation" ||
    req.nextUrl.pathname === "/customer-project-change-order";
  if (isSensitiveCustomerReview) requestHeaders.set(SENSITIVE_CUSTOMER_REVIEW_HEADER, "1");
  else requestHeaders.delete(SENSITIVE_CUSTOMER_REVIEW_HEADER);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  if (isSensitiveCustomerReview) {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
  }
  return response;
});

export default function middleware(req: NextRequest, event: NextFetchEvent) {
  if (isInspirationRoute(req.nextUrl.pathname) && !isInspirationFeedEnabled()) {
    return new NextResponse(null, { status: 404 });
  }
  return authMiddleware(req, event);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api/auth (auth routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    "/((?!api/auth|_next/static|_next/image|favicon.ico).*)",
  ],
};
