type Environment = Record<string, string | undefined>;

const RELEASE_BRANCH = "integration/release-1-homepage-security-preview";
const CLERK_DEVELOPMENT_DOMAIN = "sure-horse-2.clerk.accounts.dev$";
const TEST_DATABASE_HOSTS = new Set([
  "ep-polished-sky-bc3sq2xz.us-east-1.aws.neon.tech",
  "ep-polished-sky-bc3sq2xz-pooler.us-east-1.aws.neon.tech",
  "ep-polished-sky-bc3sq2xz-pooler.c-16.us-east-1.aws.neon.tech",
]);
const DATABASE_PARAMETERS = new Set([
  "sslmode", "channel_binding", "connect_timeout", "pool_timeout",
  "connection_limit", "pgbouncer", "schema",
]);
const PREVIEW_READ_ONLY_API_ROUTES = new Set([
  "/api/contractors/profile",
  "/api/jobs",
  "/api/notifications",
  "/api/threads",
]);

export function isRestrictedEnvironment(env: Environment): boolean {
  if (env.VERCEL_ENV === "production" || env.VERCEL_ENV === "development") return false;
  if (env.VERCEL_ENV === "preview") return true;
  return Boolean(env.VERCEL_ENV || env.VERCEL || env.NODE_ENV === "production");
}

export function isAllowedPreviewUploadType(
  env: Environment,
  uploadType: string,
): boolean {
  return !isRestrictedEnvironment(env) || uploadType === "leads";
}

function isTestDatabase(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      !TEST_DATABASE_HOSTS.has(url.hostname) ||
      (url.port && url.port !== "5432") ||
      url.pathname !== "/neondb" ||
      !url.username || !url.password ||
      url.hash ||
      !["require", "verify-full"].includes(url.searchParams.get("sslmode") || "")
    ) return false;

    for (const key of url.searchParams.keys()) {
      if (!DATABASE_PARAMETERS.has(key) || url.searchParams.getAll(key).length !== 1) return false;
    }
    return !url.searchParams.has("schema") || url.searchParams.get("schema") === "public";
  } catch {
    return false;
  }
}

export function isIsolatedReleasePreview(env: Environment): boolean {
  const key = env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || "";
  let matchesDevelopmentInstance = false;
  if (/^pk_test_[A-Za-z0-9+/]+={0,2}$/.test(key)) {
    try {
      matchesDevelopmentInstance = atob(key.slice("pk_test_".length)) === CLERK_DEVELOPMENT_DOMAIN;
    } catch {
      matchesDevelopmentInstance = false;
    }
  }
  return (
    env.VERCEL_ENV === "preview" &&
    env.VERCEL_GIT_COMMIT_REF === RELEASE_BRANCH &&
    env.QUOTEXBERT_PREVIEW_ISOLATED === "true" &&
    isTestDatabase(env.DATABASE_URL) &&
    matchesDevelopmentInstance &&
    /^sk_test_[A-Za-z0-9_]{10,}$/.test(env.CLERK_SECRET_KEY || "")
  );
}

async function isApprovedPreviewAI(env: Environment): Promise<boolean> {
  const key = env.OPENAI_API_KEY?.trim();
  const fingerprint = env.PREVIEW_OPENAI_KEY_SHA256;
  if (
    env.PREVIEW_AI_BUDGET_VERIFIED !== "true" ||
    !key?.startsWith("sk-proj-") ||
    !/^proj_[A-Za-z0-9]+$/.test(env.OPENAI_PROJECT_ID || "") ||
    env.PREVIEW_OPENAI_PROJECT_ID !== env.OPENAI_PROJECT_ID ||
    (env.OPENAI_BASE_URL !== undefined && env.OPENAI_BASE_URL !== "https://api.openai.com/v1") ||
    !fingerprint || !/^[a-f0-9]{64}$/.test(fingerprint)
  ) return false;

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const actual = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return actual === fingerprint;
}

export async function allowPreviewRequest(
  env: Environment,
  pathname: string,
  method: string,
): Promise<boolean> {
  if (!isRestrictedEnvironment(env)) return true;
  if (!isIsolatedReleasePreview(env)) return false;

  if (pathname === "/api/user/role") return method === "POST";
  if (pathname === "/api/ai-estimates/save") return method === "POST";
  if (pathname === "/api/upload") return method === "POST";
  if (pathname === "/api/estimate") return method === "POST" && await isApprovedPreviewAI(env);
  if (method !== "GET" && method !== "HEAD") return false;

  return (
    ["/", "/onboarding", "/onboarding/role", "/select-role", "/profile",
      "/contractor/dashboard", "/create-lead", "/unauthorized",
      "/api/private-photo",
      "/branding/quotexbert-qx-icon-display.webp",
      "/branding/quotexbert-wordmark-display.webp"].includes(pathname) ||
    PREVIEW_READ_ONLY_API_ROUTES.has(pathname) ||
    /^\/api\/threads\/[^/]+\/messages$/.test(pathname) ||
    /^\/(?:sign-in|sign-up)(?:\/[^/]+)*$/.test(pathname)
  );
}
