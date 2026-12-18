import {
  badRequest,
  conflict,
  notFound,
  serverError,
  withTenant,
  ApiFailure,
} from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { log } from "@/lib/log";
import { z, uuid } from "@/lib/validation";
import { createSupabaseSamlProvider } from "@/lib/sso-admin";

const ActivateSchema = z
  .object({
    metadataUrl: z.string().url().optional(),
    metadataXml: z.string().min(10).optional(),
  })
  .refine((v) => !!v.metadataUrl || !!v.metadataXml, {
    message: "Provide metadataUrl or metadataXml",
  });

/**
 * Ingest the IdP SAML metadata and register the provider with
 * Supabase. Requires status='verified'. On success, the row flips to
 * 'active' and `signInWithSSO({ domain })` starts working for end
 * users. The Supabase-side provider is bound to this single domain,
 * so two tenants cannot share a provider even if their IdPs overlap.
 */
export const POST = withTenant(
  {
    permission: PERMISSIONS.ADMIN_SETTINGS,
    body: ActivateSchema,
    params: z.object({ id: uuid }),
  },
  async ({ db, tenantUser, body, params: { id } }) => {
    const { data: row, error: readError } = await db
      .from("tenant_sso_domains")
      .select("id, domain, status, providerId, updatedAt")
      .eq("id", id)
      .maybeSingle();
    if (readError) throw readError;
    if (!row) throw notFound();
    if (row.status !== "verified" && row.status !== "error") {
      throw badRequest(`Domain must be verified first (current status: ${row.status})`);
    }
    if (row.providerId) {
      // Already has a provider. For MVP we refuse to double-create;
      // admin can delete and re-add to change metadata.
      throw conflict(
        "This domain already has a registered provider. Remove and re-add it to change the metadata."
      );
    }

    // Claim the row before calling Supabase. Two activations at once (a
    // double-click, two admins) both passed the checks above and each created
    // a provider upstream, leaving one nobody here knew about. The claim only
    // matches the row as it was read, so the second request finds it changed
    // and stops before reaching Supabase. No status means "activating", so
    // the read's updatedAt is the version the claim must still see.
    const { data: claimed, error: claimError } = await db
      .from("tenant_sso_domains")
      .update({ updatedAt: new Date().toISOString() })
      .eq("id", id)
      .eq("updatedAt", row.updatedAt)
      .is("providerId", null)
      .in("status", ["verified", "error"])
      .select("id");
    if (claimError) throw claimError;
    if (!claimed || claimed.length === 0) {
      throw conflict(
        "This domain is already being activated. Wait a moment, then refresh to see the result."
      );
    }

    let provider;
    try {
      provider = await createSupabaseSamlProvider({
        metadataXml: body.metadataXml,
        metadataUrl: body.metadataUrl,
        domains: [row.domain],
      });
    } catch (err) {
      // Park the row in `error` so the admin can see what went wrong
      // instead of the UI silently rolling back.
      const { error: parkError } = await db
        .from("tenant_sso_domains")
        .update({
          status: "error",
          updatedAt: new Date().toISOString(),
        })
        .eq("id", id);
      // The provider failure is the one worth returning — this is only the
      // record of it — but a parking failure means the row keeps its old
      // status and the admin sees no sign anything went wrong.
      if (parkError) {
        log.error("[sso] could not park domain in error state", parkError, {
          tenantId: tenantUser.tenantId,
          userId: tenantUser.id,
          route: "POST /api/admin/sso/[id]/activate",
          ssoDomainId: id,
        });
      }
      if (err instanceof ApiFailure) throw err;
      // Supabase's answer about the IdP metadata (unparseable XML, an
      // unreachable metadata URL) is what the admin needs to fix it.
      throw badRequest(err instanceof Error ? err.message : String(err));
    }

    const now = new Date().toISOString();
    // The provider now exists upstream. If this row does not record it, the
    // domain stays inactive here while SSO is live there — and re-activating
    // would create a second provider for the same domain.
    const { error: activateError } = await db
      .from("tenant_sso_domains")
      .update({
        status: "active",
        providerId: provider.id,
        metadataUrl: body.metadataUrl || null,
        updatedAt: now,
      })
      .eq("id", id);
    if (activateError) {
      throw serverError(
        `The SSO provider was created (${provider.id}) but this domain could not be ` +
          `marked active. Do not retry — remove the provider first.`,
        activateError
      );
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "sso.domain.activated",
      entityType: "tenant",
      entityId: tenantUser.tenantId,
      details: { domain: row.domain, providerId: provider.id },
    });

    return {
      ok: true,
      status: "active",
      providerId: provider.id,
    };
  }
);
