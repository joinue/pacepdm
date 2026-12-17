/**
 * Just-in-Time provisioning for SSO users.
 *
 * When a user signs in via Supabase SAML and no `tenant_users` row
 * exists for them yet, this module creates one — but only if the
 * user's email domain is explicitly registered in `tenant_sso_domains`
 * for some tenant. Otherwise we refuse to provision (returning `null`)
 * so the caller can bounce the user to /onboarding with a clear message.
 *
 * The design is deliberately "block, not merge": if a SAML-authed user
 * already has a tenant_users row in a different tenant than the one
 * their domain maps to, the existing row wins (the caller never reaches
 * this module for them). Cross-tenant migration is a support operation,
 * not a login-path side effect.
 *
 * Only an identity that came from the domain's own provider is provisioned.
 * Supabase does not check a SAML assertion's email against the provider's
 * domains (supabase/auth, samlacs.go), so any workspace that activated SSO
 * for its own domain could have its IdP assert "ceo@acme.com" and, without
 * this check, be signed into Acme's workspace, adopting the real member's
 * row. A password or magic-link account on an SSO domain is not provisioned
 * either: the domain's policy is that its people come in through its IdP.
 *
 * Idempotency: two concurrent first-logins for the same user both call
 * this function. We write through ON CONFLICT on (tenantId, authUserId)
 * so the second insert becomes a no-op and both return successfully.
 */

import { getServiceClient } from "@/lib/db";

interface JitParams {
  authUserId: string;
  email: string;
  metadata: Record<string, unknown> | undefined;
  /** Supabase SSO provider ids this auth user has signed in with: `ssoProviderIds(user)`. */
  ssoProviderIds: string[];
}

interface JitResult {
  tenantId: string;
  tenantUserId: string;
}

export async function jitProvisionSsoUser(params: JitParams): Promise<JitResult | null> {
  const domain = emailDomain(params.email);
  if (!domain) return null;

  const db = getServiceClient();

  // Look up the SSO domain mapping. Only rows with status='active'
  // participate in JIT — pending/verified/error rows are inert. This
  // mirrors the /api/auth/sso/resolve filter and is load-bearing: an
  // unverified row must not auto-provision users.
  const { data: mapping } = await db
    .from("tenant_sso_domains")
    .select("tenantId, jitRoleId, providerId")
    .eq("domain", domain)
    .eq("status", "active")
    .maybeSingle();

  if (!mapping) return null;
  if (!mapping.providerId || !params.ssoProviderIds.includes(mapping.providerId)) return null;

  // Double-check there isn't already a row for this authUserId (race with
  // the caller's own SELECT). If there is, we're done.
  const { data: preexisting } = await db
    .from("tenant_users")
    .select("id, tenantId")
    .eq("authUserId", params.authUserId)
    .maybeSingle();
  if (preexisting) {
    return { tenantId: preexisting.tenantId, tenantUserId: preexisting.id };
  }

  // Adoption path — the common migration case. An existing password
  // user logs in via SSO for the first time; Supabase creates a new
  // SAML identity with a different authUserId. Their tenant_users row
  // (keyed on email + tenant) is still there, with all their history
  // attached. We rewrite `authUserId` on the existing row instead of
  // inserting a second one, so audit trails, checkouts, and approvals
  // stay wired up.
  const { data: byEmail } = await db
    .from("tenant_users")
    .select("id, tenantId, acceptedAt")
    .eq("tenantId", mapping.tenantId)
    .eq("email", params.email)
    .maybeSingle();
  if (byEmail) {
    const now = new Date().toISOString();
    // The adoption path: this is what attaches the existing member row —
    // and all of its history — to the identity that just signed in. If it
    // does not land, returning success hands back a tenantUserId that is not
    // linked to this auth user, and the next sign-in provisions a second row
    // with none of the history.
    //
    // Signing in through the IdP is acceptance: an invitee who never set a
    // password does not need one now.
    const { error } = await db
      .from("tenant_users")
      .update({
        authUserId: params.authUserId,
        ssoProvisioned: true,
        lastSsoLoginAt: now,
        updatedAt: now,
        ...(byEmail.acceptedAt === null ? { acceptedAt: now } : {}),
      })
      .eq("id", byEmail.id);
    if (error) throw new Error(`Could not link the SSO identity to this member: ${error.message}`);
    return { tenantId: byEmail.tenantId, tenantUserId: byEmail.id };
  }

  const fullName = inferFullName(params.metadata, params.email);
  const now = new Date().toISOString();
  const { v4: uuid } = await import("uuid");
  const tenantUserId = uuid();

  const { error: insertErr } = await db.from("tenant_users").insert({
    id: tenantUserId,
    tenantId: mapping.tenantId,
    authUserId: params.authUserId,
    email: params.email,
    fullName,
    roleId: mapping.jitRoleId,
    isActive: true,
    ssoProvisioned: true,
    lastSsoLoginAt: now,
    // Provisioned on sign-in, so there is nothing left to accept.
    acceptedAt: now,
    createdAt: now,
    updatedAt: now,
  });

  if (insertErr) {
    // 23505 = unique_violation. A racing request won; fetch its row and
    // return success so the caller can proceed.
    if (`${insertErr.code || ""}`.startsWith("235")) {
      const { data: raced } = await db
        .from("tenant_users")
        .select("id, tenantId")
        .eq("authUserId", params.authUserId)
        .maybeSingle();
      if (raced) return { tenantId: raced.tenantId, tenantUserId: raced.id };
    }
    console.error("[sso-jit] provision failed:", insertErr);
    return null;
  }

  return { tenantId: mapping.tenantId, tenantUserId };
}

/**
 * The SSO provider ids on a Supabase user. A SAML sign-in records its
 * provider as "sso:<provider id>" on the identity and in app_metadata.
 */
export function ssoProviderIds(user: {
  app_metadata?: Record<string, unknown>;
  identities?: Array<{ provider?: string }> | null;
}): string[] {
  const names = new Set<string>();
  const meta = user.app_metadata ?? {};
  if (typeof meta.provider === "string") names.add(meta.provider);
  if (Array.isArray(meta.providers)) {
    for (const p of meta.providers) if (typeof p === "string") names.add(p);
  }
  for (const identity of user.identities ?? []) {
    if (typeof identity.provider === "string") names.add(identity.provider);
  }
  return [...names].filter((n) => n.startsWith("sso:")).map((n) => n.slice(4));
}

export function emailDomain(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at < 0 || at === email.length - 1) return null;
  return email.slice(at + 1).toLowerCase();
}

function inferFullName(metadata: Record<string, unknown> | undefined, email: string): string {
  if (metadata) {
    for (const key of ["full_name", "name", "fullName"]) {
      const v = metadata[key];
      if (typeof v === "string" && v.trim().length > 0) return v.trim();
    }
    const first = metadata.given_name;
    const last = metadata.family_name;
    if (typeof first === "string" && typeof last === "string") {
      return `${first} ${last}`.trim();
    }
  }
  // Fall back to the local part of the email so the profile page
  // doesn't render a blank name until they update it themselves.
  const local = email.slice(0, email.lastIndexOf("@"));
  return local || email;
}
