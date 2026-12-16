import { withTenant, badRequest, notFound, type TenantUser } from "@/lib/api-route";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { v4 as newId } from "uuid";
import { z, nonEmptyString, uuid } from "@/lib/validation";
import { loadFolder } from "@/lib/folder-access-guards";
import type { ScopedDb } from "@/lib/tenant-db";

/**
 * CRUD for a folder's own ACL rows.
 *
 * Two kinds of caller may manage them: tenant access managers
 * (FOLDER_MANAGE_ACCESS) for any folder, and anyone holding ADMIN on this
 * folder — through a row on it or an ancestor — without the tenant
 * permission. A folder the caller cannot see is a 404 either way, so its
 * existence is not leaked.
 */

const ParamsSchema = z.object({ folderId: uuid });

const CreateRowSchema = z.object({
  principalType: z.enum(["USER", "ROLE"]),
  principalId: nonEmptyString,
  level: z.enum(["VIEW", "EDIT", "ADMIN"]),
  effect: z.enum(["ALLOW", "DENY"]).optional(),
  inherited: z.boolean().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});

const DeleteQuerySchema = z.object({ rowId: nonEmptyString });

async function loadManagedFolder(
  db: ScopedDb,
  tenantUser: TenantUser,
  permissions: string[],
  folderId: string
) {
  const isTenantManager = hasPermission(permissions, PERMISSIONS.FOLDER_MANAGE_ACCESS);
  return loadFolder(db, tenantUser, folderId, isTenantManager ? "view" : "admin", {
    select: "id",
  });
}

export const GET = withTenant(
  { params: ParamsSchema },
  async ({ db, tenantUser, permissions, params }) => {
    await loadManagedFolder(db, tenantUser, permissions, params.folderId);

    // Only rows attached directly to this folder. Inherited rows from
    // ancestors are visible via the UI's "effective access" view, which the
    // client computes by walking up the tree.
    // lint-conventions-allow: unpaged-read — bounded by construction: the access entries on one
    // folder, set by hand.
    const { data, error } = await db
      .from("folder_access")
      .select("*, grantedBy:tenant_users!folder_access_grantedById_fkey(id, fullName, email)")
      .eq("folderId", params.folderId)
      .order("grantedAt", { ascending: false });
    if (error) throw new Error(error.message);

    return data ?? [];
  }
);

export const POST = withTenant(
  { params: ParamsSchema, body: CreateRowSchema },
  async ({ db, tenantUser, permissions, params, body }) => {
    await loadManagedFolder(db, tenantUser, permissions, params.folderId);
    const { principalType, principalId, level, effect, inherited, expiresAt, note } = body;

    // The principal must exist in this tenant. Both tables are tenant-scoped,
    // so a typo, a stale id, or another tenant's id simply does not resolve.
    const principalTable = principalType === "USER" ? "tenant_users" : "roles";
    const { data: principal } = await db
      .from(principalTable)
      .select("id")
      .eq("id", principalId)
      .maybeSingle();
    if (!principal) {
      throw badRequest(
        principalType === "USER" ? "User not found in this tenant" : "Role not found in this tenant"
      );
    }

    const { data: row, error } = await db
      .from("folder_access")
      .insert({
        id: newId(),
        folderId: params.folderId,
        principalType,
        principalId,
        level,
        effect: effect ?? "ALLOW",
        inherited: inherited ?? true,
        grantedById: tenantUser.id,
        grantedAt: new Date().toISOString(),
        expiresAt: expiresAt ?? null,
        note: note ?? null,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "folder.access.grant",
      entityType: "folder",
      entityId: params.folderId,
      details: { principalType, principalId, level, effect: effect ?? "ALLOW" },
    });

    return row;
  }
);

export const DELETE = withTenant(
  { params: ParamsSchema, query: DeleteQuerySchema },
  async ({ db, tenantUser, permissions, params, query }) => {
    await loadManagedFolder(db, tenantUser, permissions, params.folderId);

    // The row must belong to this folder as well as this tenant. The scoped
    // client covers the tenant; the folderId filter covers the rest.
    const { data: existing } = await db
      .from("folder_access")
      .select("id, principalType, principalId, level")
      .eq("id", query.rowId)
      .eq("folderId", params.folderId)
      .maybeSingle();
    if (!existing) throw notFound("Access row not found");

    const { error } = await db.from("folder_access").delete().eq("id", query.rowId);
    if (error) throw new Error(error.message);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "folder.access.revoke",
      entityType: "folder",
      entityId: params.folderId,
      details: {
        principalType: existing.principalType,
        principalId: existing.principalId,
        level: existing.level,
      },
    });

    return { success: true };
  }
);
