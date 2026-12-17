import type { Metadata } from "next";
import { cache } from "react";
import { getSession } from "@/lib/auth";
import { serverEnv } from "@/lib/env";

/**
 * The platform admin: the people who run PACE itself, not an admin of one
 * workspace. They are named by sign-in email in `PACE_OPERATOR_EMAILS`, never
 * by a role, because a role belongs to a tenant and any tenant can make one
 * called "Admin". Unset, nobody is one.
 */
export function isPlatformAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return serverEnv.operatorEmails.includes(email.trim().toLowerCase());
}

/**
 * The signed-in platform admin, or null for anyone else (signed out included).
 * Rides on the cached session resolver, so the layout and the page beneath it
 * pay for one lookup between them.
 */
export const getPlatformAdmin = cache(async () => {
  const user = await getSession();
  if (!user || !isPlatformAdminEmail(user.email)) return null;
  return user;
});

/** The tab title of a page that is not there, the same as the app's 404. */
export const NOT_FOUND_TITLE = "Page not found · PACE PDM";

/**
 * A portal page's `generateMetadata`: its own title for a platform admin, and
 * the plain 404 title for anyone else. Next works out a page's metadata even
 * when its layout answers with a 404, so a static title would put "Help
 * feedback · PACE admin" in a refused visitor's tab and give the portal away.
 *
 *   export const generateMetadata = platformPageMetadata("Bug reports");
 */
export function platformPageMetadata(title: string) {
  return async function generateMetadata(): Promise<Metadata> {
    return (await getPlatformAdmin()) ? { title } : { title: { absolute: NOT_FOUND_TITLE } };
  };
}
