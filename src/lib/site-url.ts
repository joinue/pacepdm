import { publicEnv } from "@/lib/env";

/**
 * The public site's origin (`https://pacepdm.com`): where marketing and the
 * help center are served, and so what the sitemap and canonical links name.
 *
 * `NEXT_PUBLIC_MARKETING_URL` when it is set, otherwise the app's origin with
 * its `app.` taken off, the same fallback the proxy uses.
 */
export function siteOrigin(): string {
  const explicit = publicEnv.marketingUrl;
  if (explicit) return explicit.replace(/\/$/, "");
  const app = publicEnv.appUrl;
  if (app && URL.canParse(app)) {
    const url = new URL(app);
    url.hostname = url.hostname.replace(/^app\./, "");
    return url.origin;
  }
  return "https://pacepdm.com";
}
