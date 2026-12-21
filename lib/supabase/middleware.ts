import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicConfig, hasSupabasePublicConfig } from "./config";

const PROTECTED_PREFIXES = [
  "/onboarding",
  "/dashboard",
  "/inventory",
  "/quick-sale",
  "/purchases",
  "/insights",
  "/khata",
];

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

const DEMO_COOKIE_NAME = "gallaflow_demo_mode";

function isDemoAllowedPath(pathname: string): boolean {
  return (
    pathname !== "/onboarding" &&
    isProtectedPath(pathname)
  );
}

/**
 * Refreshes the user-scoped Supabase Auth session on incoming requests and
 * redirects unauthenticated access to protected merchant/onboarding routes.
 * Allows instant Judge Demo Mode (`?demo=1` or `gallaflow_demo_mode=1` cookie)
 * on merchant workspace routes without blocking on remote auth cold starts.
 */
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const demoParam = request.nextUrl.searchParams.get("demo");
  const demoCookie = request.cookies.get(DEMO_COOKIE_NAME)?.value === "1";
  const isDemo =
    demoParam === "1" ||
    demoParam === "true" ||
    (demoParam !== "0" && demoCookie);

  if (isDemo && isDemoAllowedPath(request.nextUrl.pathname)) {
    if (demoParam === "1" || demoParam === "true") {
      supabaseResponse.cookies.set(DEMO_COOKIE_NAME, "1", {
        path: "/",
        maxAge: 2592000,
        sameSite: "lax",
      });
    }
    return supabaseResponse;
  }

  if (!hasSupabasePublicConfig()) {
    if (isProtectedPath(request.nextUrl.pathname)) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      return NextResponse.redirect(loginUrl);
    }
    return supabaseResponse;
  }

  const { url, publishableKey } = getSupabasePublicConfig();

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && isProtectedPath(request.nextUrl.pathname)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(loginUrl);
  }

  return supabaseResponse;
}
