import { notFound, withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { log } from "@/lib/log";
import { z, uuid } from "@/lib/validation";
import { deleteSupabaseSamlProvider } from "@/lib/sso-admin";

export const DELETE = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, params: z.object({ id: uuid }) },
  async ({ db, tenantUser, params: { id } }) => {
    // The scoped client keeps the read and the delete to the caller's tenant,
    // so one admin can't remove another tenant's SSO mapping by guessing an id.
    const { data: existing, error: readError } = await db
      .from("tenant_sso_domains")
      .select("domain, providerId")
      .eq("id", id)
      .maybeSingle();
    if (readError) throw readError;
    if (!existing) throw notFound();

    // If this row ever made it to `active`, there's a Supabase-side
    // SAML provider bound to the domain. Delete it before dropping
    // our row so the domain can be re-registered cleanly later.
    // Failures here are logged but non-fatal — we don't want an
    // orphaned row just because Supabase is temporarily unreachable,
    // and deleteSupabaseSamlProvider treats 404 as success.
    if (existing.providerId) {
      try {
        await deleteSupabaseSamlProvider(existing.providerId);
      } catch (err) {
        // An error, not a warning: the provider may still hold the domain
        // upstream, and someone has to remove it by hand.
        log.error("[sso.delete] Supabase provider cleanup failed", err, {
          tenantId: tenantUser.tenantId,
          userId: tenantUser.id,
          route: "DELETE /api/admin/sso/[id]",
          ssoDomainId: id,
          providerId: existing.providerId,
        });
      }
    }

    const { error } = await db.from("tenant_sso_domains").delete().eq("id", id);
    if (error) throw error;

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "sso.domain.remove",
      entityType: "tenant",
      entityId: tenantUser.tenantId,
      details: { domain: existing.domain, providerId: existing.providerId },
    });

    return { success: true };
  }
);
