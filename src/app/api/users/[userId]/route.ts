import { errorResponse } from "@/lib/api-route";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/db";
import {
  getApiTenantUser,
  hasPermission,
  permissionsExceedingActor,
  PERMISSIONS,
} from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { z, parseBody, nonEmptyString } from "@/lib/validation";
import { selectAll } from "@/lib/paged-query";
import { emailDomain } from "@/lib/sso-jit";

const UpdateUserSchema = z
  .object({
    isActive: z.boolean().optional(),
    roleId: nonEmptyString.optional(),
  })
  .refine((v) => v.isActive !== undefined || v.roleId !== undefined, {
    message: "At least one of isActive or roleId is required",
  });

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const tenantUser = await getApiTenantUser();
    if (!tenantUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const permissions = tenantUser.role.permissions as string[];

    if (!hasPermission(permissions, PERMISSIONS.ADMIN_USERS)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const parsed = await parseBody(request, UpdateUserSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    const { userId } = await params;
    const db = getServiceClient();

    // Prevent self-deactivation
    if (userId === tenantUser.id && body.isActive === false) {
      return NextResponse.json({ error: "You cannot deactivate yourself" }, { status: 400 });
    }
    // Prevent self-role-change. An admin who fat-fingers themselves
    // into a Viewer role would lock themselves out of every admin
    // surface — including this endpoint — and need DB access to
    // recover. Force them to ask a peer admin instead.
    if (userId === tenantUser.id && body.roleId !== undefined) {
      return NextResponse.json({ error: "You cannot change your own role" }, { status: 400 });
    }

    const { data: targetUser } = await db
      .from("tenant_users")
      .select("id, fullName, tenantId, roleId, authUserId")
      .eq("id", userId)
      .eq("tenantId", tenantUser.tenantId)
      .single();

    if (!targetUser) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Privilege ceiling on the person, not only on the role they get. Holding
    // "Manage users" must not let a custom role deactivate, demote or
    // reactivate someone who holds permissions it does not.
    const outranked = await targetOutranksActor(db, targetUser.roleId, permissions);
    if (outranked) return outranked;

    // Last-admin guard on deactivation, before anything is changed: refused
    // here, nothing below runs, so no checkouts are released and no audit
    // rows are written for a deactivation that did not happen.
    if (body.isActive === false && (await isAdminRole(db, targetUser.roleId))) {
      const remainingAdmins = await countOtherActiveAdmins(db, tenantUser.tenantId, userId);
      if (remainingAdmins === 0) {
        return NextResponse.json(
          { error: "Cannot deactivate the last active admin in this workspace" },
          { status: 400 }
        );
      }
    }

    // ── Reactivation ─────────────────────────────────────────────────
    // One active membership per account, the same rule invite enforces.
    // Reactivating someone who has since joined another workspace gave them
    // two active rows; findTenantUser's `.single()` fails on that, so they
    // resolved to no workspace and onboarding offered to create a third.
    if (body.isActive === true) {
      const { data: activeElsewhere, error: elsewhereError } = await db
        .from("tenant_users")
        .select("id")
        .eq("authUserId", targetUser.authUserId)
        .eq("isActive", true)
        .neq("id", userId)
        .limit(1)
        .maybeSingle();
      if (elsewhereError) throw elsewhereError;
      if (activeElsewhere) {
        return NextResponse.json(
          {
            error:
              "This user is active in another workspace. They must be deactivated there before they can be reactivated here.",
          },
          { status: 409 }
        );
      }
    }

    // ── Role change ───────────────────────────────────────────────────
    let newRoleId: string | undefined;
    let newRoleName: string | undefined;
    if (body.roleId && body.roleId !== targetUser.roleId) {
      const { data: newRole } = await db
        .from("roles")
        .select("id, name, tenantId, permissions")
        .eq("id", body.roleId)
        .single();
      if (!newRole || newRole.tenantId !== tenantUser.tenantId) {
        return NextResponse.json({ error: "Invalid role" }, { status: 400 });
      }

      // Privilege ceiling — same as role authoring. You can't promote
      // someone to a role whose permissions exceed your own.
      const newRolePerms = Array.isArray(newRole.permissions)
        ? (newRole.permissions as string[])
        : [];
      const excess = permissionsExceedingActor(newRolePerms, permissions);
      if (excess.length > 0) {
        return NextResponse.json(
          { error: `Cannot assign a role with permissions you don't hold: ${excess.join(", ")}` },
          { status: 403 }
        );
      }

      // Last-admin guard. If we're demoting the only user who holds
      // "*" on an active row, the tenant becomes unrecoverable. Count
      // active admins *other than* this target before allowing it.
      const targetIsAdmin = await isAdminRole(db, targetUser.roleId);
      const newIsAdmin = newRolePerms.includes("*");
      if (targetIsAdmin && !newIsAdmin) {
        const remainingAdmins = await countOtherActiveAdmins(db, tenantUser.tenantId, userId);
        if (remainingAdmins === 0) {
          return NextResponse.json(
            { error: "Cannot remove admin from the last active admin in this workspace" },
            { status: 400 }
          );
        }
      }

      newRoleId = newRole.id;
      newRoleName = newRole.name;
    }

    // ── Deactivation side effects ────────────────────────────────────
    // When deactivating, release all files the user has checked out so
    // they don't become permanent blockers for the rest of the team.
    let releasedCheckouts = 0;
    if (body.isActive === false) {
      // Paged (src/lib/paged-query.ts): the release below is by filter, so it
      // frees every file, but the count and the audit rows come from this
      // read, and an unpaged one stops at 1,000 with no error.
      const checkedOut = await selectAll<{ id: string; name: string }>((from, to) =>
        db
          .from("files")
          .select("id, name")
          .eq("tenantId", tenantUser.tenantId)
          .is("deletedAt", null)
          .eq("checkedOutById", userId)
          .eq("isCheckedOut", true)
          .order("id")
          .range(from, to)
      );

      if (checkedOut && checkedOut.length > 0) {
        const now = new Date().toISOString();
        // Refuse before the count and the audit rows below. Reporting N
        // checkouts released while the files stay locked to a user who has
        // just been deactivated leaves those files unreachable, with
        // everything on screen saying they were freed.
        const { error: releaseError } = await db
          .from("files")
          .update({ isCheckedOut: false, checkedOutById: null, checkedOutAt: null, updatedAt: now })
          .eq("tenantId", tenantUser.tenantId)
          .eq("checkedOutById", userId)
          .eq("isCheckedOut", true);
        if (releaseError) {
          return NextResponse.json(
            { error: `Could not release this user's checked-out files: ${releaseError.message}` },
            { status: 500 }
          );
        }
        releasedCheckouts = checkedOut.length;

        for (const file of checkedOut) {
          await logAudit({
            tenantId: tenantUser.tenantId,
            userId: tenantUser.id,
            action: "file.undo_checkout",
            entityType: "file",
            entityId: file.id,
            details: { name: file.name, reason: "user_deactivated" },
          });
        }
      }
    }

    // ── Apply ─────────────────────────────────────────────────────────
    const updates: Record<string, unknown> = {};
    if (body.isActive !== undefined) updates.isActive = body.isActive;
    if (newRoleId !== undefined) updates.roleId = newRoleId;

    const { error } = await db
      .from("tenant_users")
      .update(updates)
      .eq("id", userId)
      .eq("tenantId", tenantUser.tenantId);

    if (error) {
      // Migration 054's partial unique index, if a reactivation raced a join
      // elsewhere past the check above.
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "This user is active in another workspace." },
          { status: 409 }
        );
      }
      throw error;
    }

    if (body.isActive !== undefined) {
      await logAudit({
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        action: body.isActive ? "user.activate" : "user.deactivate",
        entityType: "user",
        entityId: userId,
        details: { targetUser: targetUser.fullName, releasedCheckouts },
      });
    }
    if (newRoleId !== undefined) {
      await logAudit({
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        action: "user.role_change",
        entityType: "user",
        entityId: userId,
        details: {
          targetUser: targetUser.fullName,
          fromRoleId: targetUser.roleId,
          toRoleId: newRoleId,
          toRoleName: newRoleName ?? null,
        },
      });
    }

    return NextResponse.json({
      success: true,
      isActive: body.isActive,
      roleId: newRoleId,
      releasedCheckouts,
    });
  } catch (err) {
    return errorResponse(err, "Failed to update user");
  }
}

/**
 * Hard-remove a tenant user. The auth.users row is preserved (the same
 * person may belong to other workspaces), but the tenant_users
 * membership row is deleted. Authored data — files, parts, BOMs, ECOs,
 * approval decisions — survives with NULL author thanks to the
 * SET NULL FKs established in migrations 035 and 038.
 *
 * Distinct from PATCH { isActive: false }: deactivation is reversible
 * and keeps the user listed in the admin UI; remove is permanent and
 * makes the row vanish. Both flows release the user's checkouts so
 * other team members aren't blocked.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const tenantUser = await getApiTenantUser();
    if (!tenantUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const permissions = tenantUser.role.permissions as string[];

    if (!hasPermission(permissions, PERMISSIONS.ADMIN_USERS)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { userId } = await params;
    const db = getServiceClient();

    if (userId === tenantUser.id) {
      return NextResponse.json({ error: "You cannot remove yourself" }, { status: 400 });
    }

    const { data: targetUser } = await db
      .from("tenant_users")
      .select("id, fullName, email, tenantId, roleId, isActive")
      .eq("id", userId)
      .eq("tenantId", tenantUser.tenantId)
      .single();

    if (!targetUser) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const outranked = await targetOutranksActor(db, targetUser.roleId, permissions);
    if (outranked) return outranked;

    // On a domain with active SSO, removing the row does not remove the
    // person: their next sign-in through the IdP provisions a fresh row
    // (src/lib/sso-jit.ts). Deactivating keeps the row, and an inactive row
    // is never re-provisioned, so that is the way to take their access away.
    const domain = targetUser.email ? emailDomain(targetUser.email) : null;
    if (domain) {
      const { data: sso, error: ssoError } = await db
        .from("tenant_sso_domains")
        .select("id")
        .eq("tenantId", tenantUser.tenantId)
        .eq("domain", domain)
        .eq("status", "active")
        .maybeSingle();
      if (ssoError) throw ssoError;
      if (sso) {
        return NextResponse.json(
          {
            error: `${targetUser.fullName} signs in through SSO for ${domain}, so removing them would let them straight back in. Deactivate them instead.`,
          },
          { status: 409 }
        );
      }
    }

    // Last-admin guard — same reasoning as deactivate. Removing the
    // only "*" holder strands the tenant.
    if (targetUser.isActive && (await isAdminRole(db, targetUser.roleId))) {
      const remainingAdmins = await countOtherActiveAdmins(db, tenantUser.tenantId, userId);
      if (remainingAdmins === 0) {
        return NextResponse.json(
          { error: "Cannot remove the last active admin in this workspace" },
          { status: 400 }
        );
      }
    }

    // Release checkouts before delete. files.checkedOutById is
    // SET NULL, so the FK alone wouldn't block the delete — but
    // leaving isCheckedOut=true with a null owner produces a row
    // nobody can check in. Clear the flag and audit the release the
    // same way deactivate does.
    let releasedCheckouts = 0;
    // Paged, as in PATCH above: the audit rows come from this read.
    const checkedOut = await selectAll<{ id: string; name: string }>((from, to) =>
      db
        .from("files")
        .select("id, name")
        .eq("tenantId", tenantUser.tenantId)
        .is("deletedAt", null)
        .eq("checkedOutById", userId)
        .eq("isCheckedOut", true)
        .order("id")
        .range(from, to)
    );

    if (checkedOut && checkedOut.length > 0) {
      const now = new Date().toISOString();
      // Refuse before the count and the audit rows below. Reporting N
      // checkouts released while the files stay locked to a user who no
      // longer has access is the worst version of this: the files are
      // unreachable and everything says they were freed.
      const { error: releaseError } = await db
        .from("files")
        .update({ isCheckedOut: false, checkedOutById: null, checkedOutAt: null, updatedAt: now })
        .eq("tenantId", tenantUser.tenantId)
        .eq("checkedOutById", userId)
        .eq("isCheckedOut", true);
      if (releaseError) {
        return NextResponse.json(
          { error: `Could not release this user's checked-out files: ${releaseError.message}` },
          { status: 500 }
        );
      }
      releasedCheckouts = checkedOut.length;

      for (const file of checkedOut) {
        await logAudit({
          tenantId: tenantUser.tenantId,
          userId: tenantUser.id,
          action: "file.undo_checkout",
          entityType: "file",
          entityId: file.id,
          details: { name: file.name, reason: "user_removed" },
        });
      }
    }

    const { error: deleteError } = await db
      .from("tenant_users")
      .delete()
      .eq("id", userId)
      .eq("tenantId", tenantUser.tenantId);

    if (deleteError) throw deleteError;

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "user.remove",
      entityType: "user",
      entityId: userId,
      details: { targetUser: targetUser.fullName, releasedCheckouts },
    });

    return NextResponse.json({ success: true, releasedCheckouts });
  } catch (err) {
    return errorResponse(err, "Failed to remove user");
  }
}

type Db = ReturnType<typeof getServiceClient>;

/** A 403 if the target's role holds permissions the actor does not. */
async function targetOutranksActor(
  db: Db,
  targetRoleId: string,
  actorPermissions: string[]
): Promise<NextResponse | null> {
  const { data: role } = await db
    .from("roles")
    .select("permissions")
    .eq("id", targetRoleId)
    .maybeSingle();
  const perms = Array.isArray(role?.permissions) ? (role.permissions as string[]) : [];
  const excess = permissionsExceedingActor(perms, actorPermissions);
  if (excess.length === 0) return null;
  return NextResponse.json(
    { error: "You cannot change a user who holds permissions you don't." },
    { status: 403 }
  );
}

async function isAdminRole(db: Db, roleId: string): Promise<boolean> {
  const { data: role } = await db.from("roles").select("permissions").eq("id", roleId).single();
  const perms = Array.isArray(role?.permissions) ? (role.permissions as string[]) : [];
  return perms.includes("*");
}

/**
 * Count active users in the tenant who hold a "*" role, excluding the
 * given userId. Used for the last-admin guard on deactivation and role
 * change. The two-step query (find admin role IDs first, then count
 * users) keeps this readable and avoids a join PostgREST won't infer.
 */
async function countOtherActiveAdmins(
  db: Db,
  tenantId: string,
  excludeUserId: string
): Promise<number> {
  const { data: roles } = await db.from("roles").select("id, permissions").eq("tenantId", tenantId);
  const adminRoleIds = (roles || [])
    .filter((r) => Array.isArray(r.permissions) && (r.permissions as string[]).includes("*"))
    .map((r) => r.id);
  if (adminRoleIds.length === 0) return 0;

  const { count } = await db
    .from("tenant_users")
    .select("*", { count: "exact", head: true })
    .eq("tenantId", tenantId)
    .eq("isActive", true)
    .neq("id", excludeUserId)
    .in("roleId", adminRoleIds);
  return count ?? 0;
}
