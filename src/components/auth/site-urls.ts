import { publicEnv } from "@/lib/env";

/**
 * The public site's origin, seen from the app. The marketing site is the apex
 * of the app's domain unless NEXT_PUBLIC_MARKETING_URL says otherwise; on
 * localhost there is no subdomain, so links stay relative.
 */
function siteOrigin(): string {
  const explicit = publicEnv.marketingUrl?.replace(/\/$/, "");
  if (explicit) return explicit;
  const appUrl = publicEnv.appUrl || "";
  if (appUrl.includes("://app.")) return appUrl.replace("://app.", "://").replace(/\/$/, "");
  return "";
}

export function homepageUrl(): string {
  return siteOrigin() || "/";
}

/** A page on the public site, such as `/terms`. */
export function siteUrl(path: `/${string}`): string {
  return `${siteOrigin()}${path}`;
}
