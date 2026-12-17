import { cache } from "react";
import { getSession } from "@/lib/auth";
import { serverEnv } from "@/lib/env";

/**
 * The platform admin: the people who run PACE itself, not an admin of one
 * workspace. They are named by sign-in email in `PACE_OPERATOR_EMAILS`, never
 * by a role, because a role belongs to a tenant and any tenant can make one
 * called "Admin". Unset, nobody is one. The same list opens /operator/help.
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
