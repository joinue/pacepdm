/**
 * The public site's own pages: served on the apex (pacepdm.com) to anyone,
 * and redirected there from the app subdomain. The proxy reads this
 * (`src/lib/supabase/middleware.ts`); `/` and `/api` have rules of their own.
 */
export function isSitePath(pathname: string): boolean {
  return (
    pathname === "/marketing" ||
    pathname.startsWith("/marketing/") ||
    pathname === "/privacy" ||
    pathname === "/terms" ||
    pathname === "/help" ||
    pathname.startsWith("/help/") ||
    pathname === "/sitemap.xml" ||
    pathname === "/robots.txt"
  );
}
