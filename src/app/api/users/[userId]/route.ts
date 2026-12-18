import {
  withTenant,
  badRequest,
  conflict,
  forbidden,
  notFound,
  serverError,
} from "@/lib/api-route";
import { permissionsExceedingActor, PERMISSIONS } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { z, uuid } from "@/lib/validation";
import { selectAll } from "@/lib/paged-query";
import { emailDomain } from "@/lib/sso-jit";
import type { ScopedDb } from "@/lib/tenant-db";

const Params = z.object({ userId: uuid });

const UpdateUserSchema = z
  .object({
    isActive: z.boolean().optional(),
    roleId: uuid.optional(),
  })
  .refine((v) => v.isActive !== undefined || v.roleId !== undefined, {
    message: "At least one of isActive or roleId is required",
  });

export const PATCH = withTenant(
  { permission: PERMISSIONS.ADMIN_USERS, params: Params, body: UpdateUserSchema },
  async ({ db, tenantUser, permissions, params, body }) => {
    const { userId } = params;

    // Prevent self-deactivation
    if (userId === tenantUser.id && body.isActive === false) {
      throw badRequest("You cannot deactivate yourself");
    }
    // Prevent self-role-change. An admin who fat-fingers themselves into a
    // Viewer role would lock themselves out of every admin surface — including
    // this endpoint — and need DB access to recover. Force them to ask a peer
    // admin instead.
    if (userId === tenantUser.id && body.roleId !== undefined) {
      throw badRequest("You cannot change your own role");
    }

    const { data: targetUser, error: targetError } = await db
      .from("tenant_users")
      .select("id, fullName, roleId, authUserId")
      .eq("id", userId)
      .maybeSingle();
    if (targetError) throw targetError;
    if (!targetUser) throw notFound("User not found");

    // Privilege ceiling on the person, not only on the role they get. Holding
    // "Manage users" must not let a custom role deactivate, demote or
    // reactivate someone who holds permissions it does not.
    await refuseIfTargetOutranksActor(db, targetUser.roleId, permissions);

    // Last-admin guard on deactivation, before anything is changed: refused
    // here, nothing below runs, so no checkouts are released and no audit
    // rows are written for a deactivation that did not happen.
    if (body.isActive === false && (await isAdminRole(db, targetUser.roleId))) {
      const remainingAdmins = await countOtherActiveAdmins(db, userId);
      if (remainingAdmins === 0) {
        throw badRequest("Cannot deactivate the last active admin in this workspace");
      }
    }

    // ── Reactivation ─────────────────────────────────────────────────
    // One active membership per account, the same rule invite enforces.
    // Reactivating someone who has since joined another workspace gave them
    // two active rows; findTenantUser's `.single()` fails on that, so they
    // resolved to no workspace and onboarding offered to create a third.
    if (body.isActive === true) {
      const { data: activeElsewhere, error: elsewhereError } = await db
        .unscoped(
          "one active membership per account: the other membership being looked for is in another workspace by definition"
        )
        .from("tenant_users")
        .select("id")
        .eq("authUserId", targetUser.authUserId)
        .eq("isActive", true)
        .neq("id", userId)
        .limit(1)
        .maybeSingle();
      if (elsewhereError) throw elsewhereError;
      if (activeElsewhere) {
        throw conflict(
          "This user is active in another workspace. They must be deactivated there before they can be reactivated here."
        );
      }
    }

    // ── Role change ───────────────────────────────────────────────────
    let newRoleId: string | undefined;
    let newRoleName: string | undefined;
    if (body.roleId && body.roleId !== targetUser.roleId) {
      // Scoped: a role from another tenant reads as no role at all.
      const { data: newRole, error: roleError } = await db
        .from("roles")
        .select("id, name, permissions")
        .eq("id", body.roleId)
        .maybeSingle();
      if (roleError) throw roleError;
      if (!newRole) throw badRequest("Invalid role");

      // Privilege ceiling — same as role authoring. You can't promote
      // someone to a role whose permissions exceed your own.
      const newRolePerms = Array.isArray(newRole.permissions)
        ? (newRole.permissions as string[])
        : [];
      const excess = permissionsExceedingActor(newRolePerms, permissions);
      if (excess.length > 0) {
        throw forbidden(
          `Cannot assign a role with permissions you don't hold: ${excess.join(", ")}`
        );
      }

      // Last-admin guard. If we're demoting the only user who holds "*" on an
      // active row, the tenant becomes unrecoverable. Count active admins
      // *other than* this target before allowing it.
      const targetIsAdmin = await isAdminRole(db, targetUser.roleId);
      const newIsAdmin = newRolePerms.includes("*");
      if (targetIsAdmin && !newIsAdmin) {
        const remainingAdmins = await countOtherActiveAdmins(db, userId);
        if (remainingAdmins === 0) {
          throw badRequest("Cannot remove admin from the last active admin in this workspace");
        }
      }

      newRoleId = newRole.id;
      newRoleName = newRole.name;
    }

    // ── Deactivation side effects ────────────────────────────────────
    // When deactivating, release all files the user has checked out so they
    // don't become permanent blockers for the rest of the team.
    let releasedCheckouts = 0;
    if (body.isActive === false) {
      releasedCheckouts = await releaseCheckouts(db, tenantUser, userId, "user_deactivated");
    }

    // ── Apply ─────────────────────────────────────────────────────────
    const updates: Record<string, unknown> = {};
    if (body.isActive !== undefined) updates.isActive = body.isActive;
    if (newRoleId !== undefined) updates.roleId = newRoleId;

    if (Object.keys(updates).length > 0) {
      const { error } = await db.from("tenant_users").update(updates).eq("id", userId);
      if (error) {
        // Migration 054's partial unique index, if a reactivation raced a join
        // elsewhere past the check above.
        if (error.code === "23505") throw conflict("This user is active in another workspace.");
        throw error;
      }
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

    return {
      success: true,
      isActive: body.isActive,
      roleId: newRoleId,
      releasedCheckouts,
    };
  }
);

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
export const DELETE = withTenant(
  { permission: PERMISSIONS.ADMIN_USERS, params: Params },
  async ({ db, tenantUser, permissions, params }) => {
    const { userId } = params;

    if (userId === tenantUser.id) throw badRequest("You cannot remove yourself");

    const { data: targetUser, error: targetError } = await db
      .from("tenant_users")
      .select("id, fullName, email, roleId, isActive")
      .eq("id", userId)
      .maybeSingle();
    if (targetError) throw targetError;
    if (!targetUser) throw notFound("User not found");

    await refuseIfTargetOutranksActor(db, targetUser.roleId, permissions);

    // On a domain with active SSO, removing the row does not remove the
    // person: their next sign-in through the IdP provisions a fresh row
    // (src/lib/sso-jit.ts). Deactivating keeps the row, and an inactive row
    // is never re-provisioned, so that is the way to take their access away.
    const domain = targetUser.email ? emailDomain(targetUser.email) : null;
    if (domain) {
      const { data: sso, error: ssoError } = await db
        .from("tenant_sso_domains")
        .select("id")
        .eq("domain", domain)
        .eq("status", "active")
        .maybeSingle();
      if (ssoError) throw ssoError;
      if (sso) {
        throw conflict(
          `${targetUser.fullName} signs in through SSO for ${domain}, so removing them would let them straight back in. Deactivate them instead.`
        );
      }
    }

    // Last-admin guard — same reasoning as deactivate. Removing the only "*"
    // holder strands the tenant.
    if (targetUser.isActive && (await isAdminRole(db, targetUser.roleId))) {
      const remainingAdmins = await countOtherActiveAdmins(db, userId);
      if (remainingAdmins === 0) {
        throw badRequest("Cannot remove the last active admin in this workspace");
      }
    }

    // Release checkouts before delete. files.checkedOutById is SET NULL, so
    // the FK alone wouldn't block the delete — but leaving isCheckedOut=true
    // with a null owner produces a row nobody can check in. Clear the flag and
    // audit the release the same way deactivate does.
    const releasedCheckouts = await releaseCheckouts(db, tenantUser, userId, "user_removed");

    const { error: deleteError } = await db.from("tenant_users").delete().eq("id", userId);
    if (deleteError) throw deleteError;

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "user.remove",
      entityType: "user",
      entityId: userId,
      details: { targetUser: targetUser.fullName, releasedCheckouts },
    });

    return { success: true, releasedCheckouts };
  }
);

/**
 * Free every file the user has checked out, with an audit row for each, and
 * return how many. Refuses before the count and the audit rows: reporting N
 * checkouts released while the files stay locked to a user who is losing
 * access leaves those files unreachable, with everything on screen saying
 * they were freed.
 */
async function releaseCheckouts(
  db: ScopedDb,
  actor: { id: string; tenantId: string },
  userId: string,
  reason: "user_deactivated" | "user_removed"
): Promise<number> {
  // Paged (src/lib/paged-query.ts): the release below is by filter, so it
  // frees every file, but the count and the audit rows come from this read,
  // and an unpaged one stops at 1,000 with no error.
  const checkedOut = await selectAll<{ id: string; name: string }>((from, to) =>
    db
      .from("files")
      .select("id, name")
      .is("deletedAt", null)
      .eq("checkedOutById", userId)
      .eq("isCheckedOut", true)
      .order("id")
      .range(from, to)
  );
  if (checkedOut.length === 0) return 0;

  const { error: releaseError } = await db
    .from("files")
    .update({
      isCheckedOut: false,
      checkedOutById: null,
      checkedOutAt: null,
      updatedAt: new Date().toISOString(),
    })
    .eq("checkedOutById", userId)
    .eq("isCheckedOut", true);
  if (releaseError) {
    throw serverError(
      "Could not release this user's checked-out files, so nothing was changed.",
      releaseError
    );
  }

  for (const file of checkedOut) {
    await logAudit({
      tenantId: actor.tenantId,
      userId: actor.id,
      action: "file.undo_checkout",
      entityType: "file",
      entityId: file.id,
      details: { name: file.name, reason },
    });
  }
  return checkedOut.length;
}

/** Refuses with a 403 if the target's role holds permissions the actor does not. */
async function refuseIfTargetOutranksActor(
  db: ScopedDb,
  targetRoleId: string,
  actorPermissions: string[]
): Promise<void> {
  const { data: role, error } = await db
    .from("roles")
    .select("permissions")
    .eq("id", targetRoleId)
    .maybeSingle();
  if (error) throw error;
  const perms = Array.isArray(role?.permissions) ? (role.permissions as string[]) : [];
  if (permissionsExceedingActor(perms, actorPermissions).length > 0) {
    throw forbidden("You cannot change a user who holds permissions you don't.");
  }
}

async function isAdminRole(db: ScopedDb, roleId: string): Promise<boolean> {
  const { data: role, error } = await db
    .from("roles")
    .select("permissions")
    .eq("id", roleId)
    .maybeSingle();
  if (error) throw error;
  const perms = Array.isArray(role?.permissions) ? (role.permissions as string[]) : [];
  return perms.includes("*");
}

/**
 * Count active users in the tenant who hold a "*" role, excluding the given
 * userId. Used for the last-admin guard on deactivation, removal and role
 * change. The two-step query (find admin role IDs first, then count users)
 * keeps this readable and avoids a join PostgREST won't infer.
 */
async function countOtherActiveAdmins(db: ScopedDb, excludeUserId: string): Promise<number> {
  const { data: roles, error: rolesError } = await db.from("roles").select("id, permissions");
  if (rolesError) throw rolesError;
  const adminRoleIds = ((roles ?? []) as { id: string; permissions: unknown }[])
    .filter((r) => Array.isArray(r.permissions) && (r.permissions as string[]).includes("*"))
    .map((r) => r.id);
  if (adminRoleIds.length === 0) return 0;

  const { count, error } = await db
    .from("tenant_users")
    .select("*", { count: "exact", head: true })
    .eq("isActive", true)
    .neq("id", excludeUserId)
    .in("roleId", adminRoleIds);
  if (error) throw error;
  return count ?? 0;
}
