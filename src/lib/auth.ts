import { cache } from "react";
import type { JwtPayload } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/db";
import { redirect } from "next/navigation";
import { jitProvisionSsoUser, ssoProviderIds } from "@/lib/sso-jit";
import { log } from "@/lib/log";

// Re-export shared constants so existing imports from "@/lib/auth" still work
export {
  PERMISSIONS,
  hasPermission,
  permissionsExceedingActor,
  DEFAULT_ROLES,
  DEFAULT_METADATA_FIELDS,
} from "@/lib/permissions";

/**
 * Who is signed in, as their session token says: the claims `getClaims`
 * verified. The fields keep the names of Supabase's `User` so callers read
 * them the same way.
 */
export interface AuthCaller {
  id: string;
  email?: string;
  user_metadata: Record<string, unknown>;
  app_metadata: Record<string, unknown>;
}

export function callerFromClaims(claims: JwtPayload | null | undefined): AuthCaller | null {
  if (!claims || typeof claims.sub !== "string" || !claims.sub) return null;
  return {
    id: claims.sub,
    email: typeof claims.email === "string" && claims.email ? claims.email : undefined,
    user_metadata: (claims.user_metadata ?? {}) as Record<string, unknown>,
    app_metadata: (claims.app_metadata ?? {}) as Record<string, unknown>,
  };
}

/**
 * Resolving the caller is a token check and a database read. The check is
 * `getClaims`, which verifies the session token against the project's public
 * signing key in-process (the project signs with ES256), so it costs no call
 * to the Auth server; `getUser` did, on every request. What that gives up: a
 * session revoked on the Auth server stays valid until its token expires (an
 * hour). Someone removed from the workspace is still refused at once, because
 * `findTenantUser` runs on every request. See docs/decisions/session-check.md.
 *
 * Both the dashboard layout and the page beneath it need the caller, so an
 * uncached implementation paid for it twice before rendering a single byte.
 * `cache()` scopes memoisation to the current request, so every call after
 * the first in one render pass (layout, page, and any component that asks
 * again) is free. Nothing is shared across requests or users.
 */
const loadAuthUser = cache(async (): Promise<AuthCaller | null> => {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.auth.getClaims();
  return callerFromClaims(data?.claims);
});

/**
 * Why a status union rather than `TenantUser | null`: the two failure modes
 * redirect to different places (`/login` vs `/onboarding`), so collapsing
 * them into null would lose the information the caller needs. Keeping one
 * cached resolver — instead of one per public entry point — is what makes
 * the memoisation actually hit.
 */
type TenantUserResult =
  | { status: "ok"; tenantUser: NonNullable<Awaited<ReturnType<typeof findTenantUser>>> }
  | { status: "unauthenticated" }
  | { status: "no-tenant" };

const loadTenantUser = cache(async (): Promise<TenantUserResult> => {
  const user = await loadAuthUser();
  if (!user) return { status: "unauthenticated" };

  const tenantUser = await resolveTenantUser(
    user.id,
    user.email || null,
    user.user_metadata,
    ssoProviderIds(user)
  );
  if (!tenantUser) return { status: "no-tenant" };

  return { status: "ok", tenantUser };
});

export async function getSession() {
  return loadAuthUser();
}

export async function requireAuth() {
  const user = await loadAuthUser();
  if (!user) redirect("/login");
  return user;
}

export async function getCurrentTenantUser() {
  const result = await loadTenantUser();
  if (result.status === "unauthenticated") redirect("/login");
  if (result.status === "no-tenant") redirect("/onboarding");
  // An invitee whose link signed them in but who left before setting a
  // password. Verifying an invite token creates a session first, so nothing
  // else stops them wandering into the dashboard with no way to sign in
  // again later. Strictly null: a row without the column (migration 064 not
  // applied) must not send every user to the accept page.
  if (result.tenantUser.acceptedAt === null) redirect("/accept-invite");
  return result.tenantUser;
}

/**
 * API-safe version: returns null instead of calling redirect().
 * Use this in Route Handlers (try/catch) where redirect() would be caught.
 */
export async function getApiTenantUser() {
  const result = await loadTenantUser();
  return result.status === "ok" ? result.tenantUser : null;
}

/**
 * Find the tenant_users row for the currently authenticated Supabase user.
 * If none exists and the user's email domain matches a tenant_sso_domains
 * entry, JIT-provision a row in that tenant. An existing row always wins
 * (block semantics: we do not migrate users across tenants).
 */
async function resolveTenantUser(
  authUserId: string,
  email: string | null,
  metadata: Record<string, unknown> | undefined,
  providerIds: string[]
) {
  const existing = await findTenantUser(authUserId);
  if (existing) return existing;

  if (!email) return null;

  // No row yet — try JIT provisioning via SSO domain mapping.
  const provisioned = await jitProvisionSsoUser({
    authUserId,
    email,
    metadata,
    ssoProviderIds: providerIds,
  });
  if (!provisioned) return null;

  return findTenantUser(authUserId);
}

async function findTenantUser(authUserId: string) {
  const db = getServiceClient();
  const { data: tenantUser, error } = await db
    .from("tenant_users")
    .select(
      `
      *,
      tenant:tenants!tenant_users_tenantId_fkey(*),
      role:roles(*)
    `
    )
    .eq("authUserId", authUserId)
    .eq("isActive", true)
    .single();

  // PGRST116 is "no row", the ordinary no-workspace case. Anything else is a
  // broken query, and returning null for it sends every signed-in user to
  // /onboarding and straight back: say so instead of failing quietly.
  if (error && error.code !== "PGRST116") {
    log.error("Resolving the caller's workspace failed", error, { userId: authUserId });
  }
  if (error || !tenantUser) return null;
  return tenantUser;
}
