import { NextResponse } from "next/server";
import { badRequest, conflict, notFound, serverError, withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z, uuid } from "@/lib/validation";
import { verifyDomainOwnership } from "@/lib/sso-admin";

/**
 * Check the DNS TXT record the admin was told to add. On success,
 * flip the row from `pending_verification` → `verified`. The row is
 * still not honored by the login path — the admin must also submit
 * IdP metadata via the /activate endpoint before `signInWithSSO`
 * requests for this domain succeed.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, params: z.object({ id: uuid }) },
  async ({ db, tenantUser, params: { id } }) => {
    const { data: row, error: readError } = await db
      .from("tenant_sso_domains")
      .select("id, domain, verificationToken, status")
      .eq("id", id)
      .maybeSingle();
    if (readError) throw readError;
    if (!row) throw notFound();
    if (!row.verificationToken) {
      throw badRequest("This domain has no verification token. Delete it and add it again");
    }

    const result = await verifyDomainOwnership(row.domain, row.verificationToken);
    if (!result.ok) {
      // `error` carries the reason so the admin's toast says what DNS showed;
      // `reason` and `found` stay for anything reading them directly.
      return NextResponse.json(
        { error: result.reason, ok: false, reason: result.reason, found: result.found },
        { status: 400 }
      );
    }

    // A pending row proves nothing, so several workspaces may hold one for the
    // same domain (migration 085). The first to prove it with DNS holds it.
    const { data: heldElsewhere, error: heldError } = await db
      .unscoped("a proved SSO domain claim is exclusive across every workspace (migration 085)")
      .from("tenant_sso_domains")
      .select("id")
      .eq("domain", row.domain)
      .neq("tenantId", tenantUser.tenantId)
      .neq("status", "pending_verification")
      .limit(1)
      .maybeSingle();
    if (heldError) throw heldError;
    if (heldElsewhere) {
      throw conflict(`"${row.domain}" is already verified by another workspace.`);
    }

    const now = new Date().toISOString();
    const { error: verifyError } = await db
      .from("tenant_sso_domains")
      .update({
        status: "verified",
        verifiedAt: now,
        updatedAt: now,
      })
      .eq("id", id);
    if (verifyError) {
      // Migration 085's index: another workspace verified it in between.
      if (verifyError.code === "23505") {
        throw conflict(`"${row.domain}" is already verified by another workspace.`);
      }
      throw serverError(
        "The domain checked out, but could not be marked verified. Try verifying again.",
        verifyError
      );
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "sso.domain.verified",
      entityType: "tenant",
      entityId: tenantUser.tenantId,
      details: { domain: row.domain },
    });

    return { ok: true, status: "verified", verifiedAt: now };
  }
);
