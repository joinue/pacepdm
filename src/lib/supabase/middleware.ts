import { publicEnv } from "@/lib/env";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@/lib/safe-redirect";
import { isSitePath } from "@/lib/site-paths";
import { isAppPath } from "@/lib/app-routes";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabase = createServerClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  // `getClaims` verifies the session token against the project's public
  // signing key in-process: no call to the Auth server. It still refreshes an
  // expired session first, which is the other reason this runs here. A token
  // signed with the legacy shared secret makes it fall back to the network.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims.sub ? data.claims : null;

  return markSignedIn(request, route(request, user, supabaseResponse), Boolean(user));
}

function route(request: NextRequest, user: unknown, supabaseResponse: NextResponse): NextResponse {
  // ── Domain routing ──────────────────────────────────────────────────
  //
  // pacepdm.com (apex)       → marketing & public pages for everyone
  // app.pacepdm.com          → the application (auth, dashboard, etc.)
  // localhost / 127.0.0.1    → treated as the app host for dev
  //
  // The apex domain serves public content regardless of auth status.
  // Auth pages and app routes on the apex domain redirect to app.
  // The app subdomain never serves marketing — it redirects to apex.

  const host = request.headers.get("host") || "";
  const isAppHost =
    host.startsWith("app.") || host.includes("localhost") || host.includes("127.0.0.1");

  const pathname = request.nextUrl.pathname;

  // Public paths served on the apex domain (and allowed through on app
  // for shared links / API calls).
  const isPublicPath =
    pathname === "/" ||
    isSitePath(pathname) ||
    pathname.startsWith("/share/") ||
    pathname.startsWith("/api");

  const isAuthPath =
    pathname.startsWith("/login") ||
    pathname.startsWith("/register") ||
    pathname.startsWith("/forgot-password") ||
    pathname.startsWith("/reset-password") ||
    pathname.startsWith("/accept-invite") ||
    // The unsubscribe link in a notification email works without a sign-in.
    pathname.startsWith("/unsubscribe") ||
    pathname.startsWith("/auth");

  // ── Admin subdomain (admin.pacepdm.com) ─────────────────────────────
  //
  // The platform admin portal, and nothing else. Its pages live under
  // /platform, so `/` is rewritten there. Sign-in works here as on the app:
  // the session cookie is per host, so the portal asks once on its own.
  // Who may see it is decided by the portal's layout, not here.

  if (host.startsWith("admin.")) {
    const isPortalPath =
      pathname === "/" || pathname === "/platform" || pathname.startsWith("/platform/");
    if (isPortalPath) {
      if (!user) {
        const url = request.nextUrl.clone();
        url.pathname = "/login";
        url.search = "";
        url.searchParams.set("next", pathname === "/" ? "/platform" : pathname);
        return NextResponse.redirect(url);
      }
      if (pathname === "/") {
        const url = request.nextUrl.clone();
        url.pathname = "/platform";
        return withSessionCookies(NextResponse.rewrite(url), supabaseResponse);
      }
      return supabaseResponse;
    }
    if (user && (pathname.startsWith("/login") || pathname.startsWith("/register"))) {
      const next = safeNextPath(request.nextUrl.searchParams.get("next"));
      return NextResponse.redirect(
        new URL(next === "/" ? "/platform" : next, request.nextUrl.origin)
      );
    }
    if (isAuthPath || pathname.startsWith("/api")) return supabaseResponse;
    // The app's own pages belong on app.<domain>, the public site on the apex.
    const apex = host.replace(/^admin\./, "");
    if (isSitePath(pathname)) {
      return NextResponse.redirect(new URL(pathname + request.nextUrl.search, `https://${apex}`));
    }
    if (isAppPath(pathname)) {
      return NextResponse.redirect(
        new URL(pathname + request.nextUrl.search, `https://app.${apex}`)
      );
    }
    return supabaseResponse;
  }

  // The portal on app.<domain> → its own subdomain. Localhost and preview
  // deployments serve it at /platform directly.
  if (host.startsWith("app.") && (pathname === "/platform" || pathname.startsWith("/platform/"))) {
    return NextResponse.redirect(
      new URL(pathname + request.nextUrl.search, `https://admin.${host.slice(4)}`)
    );
  }

  // ── Apex domain (pacepdm.com) ───────────────────────────────────────

  if (!isAppHost) {
    const appOrigin = publicEnv.appUrl?.replace(/\/$/, "") || `https://app.${host}`;

    // Public pages: serve to everyone, logged-in or not.
    if (isPublicPath) {
      if (pathname === "/") {
        const url = request.nextUrl.clone();
        url.pathname = "/marketing";
        return NextResponse.rewrite(url);
      }
      return supabaseResponse;
    }

    // Auth pages and app routes: redirect to app subdomain.
    if (isAuthPath || isAppPath(pathname)) {
      return NextResponse.redirect(new URL(pathname + request.nextUrl.search, appOrigin));
    }

    // Anything else is a path neither site has: let it through to the 404.
    return supabaseResponse;
  }

  // ── App subdomain (app.pacepdm.com) / localhost ─────────────────────

  // The public site's pages (marketing, legal, help) on the app subdomain →
  // redirect to apex.
  if (isSitePath(pathname)) {
    const apexOrigin =
      publicEnv.marketingUrl?.replace(/\/$/, "") || `https://${host.replace(/^app\./, "")}`;
    return NextResponse.redirect(new URL(pathname + request.nextUrl.search, apexOrigin));
  }

  // Unauthenticated users → login (except auth pages, API, shared links).
  // The page they were after rides along as `next`, so a link from a
  // notification email still lands on the file after signing in, not on the
  // dashboard. A path the app does not have is let through instead, so a
  // signed-out visitor sees the 404 page rather than a sign-in form that
  // leads to one.
  if (!user && isAppPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (pathname !== "/") url.searchParams.set("next", pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }

  // Authenticated users on auth pages → dashboard, or wherever they were going.
  if (user && (pathname.startsWith("/login") || pathname.startsWith("/register"))) {
    const next = safeNextPath(request.nextUrl.searchParams.get("next"));
    return NextResponse.redirect(new URL(next, request.nextUrl.origin));
  }

  return supabaseResponse;
}

/**
 * The public site is on the apex and cannot see the app's session cookie,
 * which is scoped to app.<domain>. So the app leaves a marker on the parent
 * domain saying someone is signed in here, and the public site's buttons read
 * it to offer "Open PACE PDM" instead of "Sign in". It is a hint for the UI,
 * not a credential: it carries nothing, and the app still checks the session.
 * Set and cleared only on the app host, where the real session is known.
 */
export const SIGNED_IN_MARKER = "pace_signed_in";

function markSignedIn(request: NextRequest, response: NextResponse, signedIn: boolean) {
  const host = (request.headers.get("host") || "").split(":")[0];
  const isApp = host.startsWith("app.");
  if (!isApp && host !== "localhost" && host !== "127.0.0.1") return response;
  const has = request.cookies.has(SIGNED_IN_MARKER);
  if (signedIn === has) return response;
  const domain = isApp ? host.slice(4) : undefined;
  response.cookies.set(SIGNED_IN_MARKER, signedIn ? "1" : "", {
    domain,
    path: "/",
    sameSite: "lax",
    secure: isApp,
    maxAge: signedIn ? 60 * 60 * 24 * 30 : 0,
  });
  return response;
}

/** A rewrite carries the refreshed session cookies the plain response would have. */
function withSessionCookies(response: NextResponse, from: NextResponse): NextResponse {
  from.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
  return response;
}
