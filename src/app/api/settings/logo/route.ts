import { withTenant, unprocessable, serverError } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { renderWorkspaceLogo } from "@/lib/avatar-image";
import {
  WORKSPACE_LOGO_BUCKET,
  WORKSPACE_LOGO_MAX_BYTES,
  workspaceLogoKeyFor,
  workspaceLogoUrlFor,
} from "@/lib/workspace-logo";
import { readThumbnailUpload, removeThumbnail } from "@/lib/thumbnails";
import type { ScopedDb } from "@/lib/tenant-db";

/**
 * The workspace's logo: POST sets it, DELETE clears it. Gated like the rest
 * of the workspace's settings.
 *
 * The upload is never stored as it arrives. `renderWorkspaceLogo` re-encodes
 * it to a small square WebP, and that is what goes into the bucket. See
 * `src/lib/workspace-logo.ts` for where, and how the browser asks for it back.
 */

/** The key on the tenant row now. `tenants` is scoped by its own id. */
async function currentKey(db: ScopedDb): Promise<string | null> {
  const { data, error } = await db.from("tenants").select("logoKey").maybeSingle();
  if (error) {
    throw serverError("Workspace logos are not switched on for this database yet.", error);
  }
  const key = (data as { logoKey?: unknown } | null)?.logoKey;
  return typeof key === "string" ? key : null;
}

async function setKey(db: ScopedDb, key: string | null) {
  const { error } = await db
    .from("tenants")
    .update({ logoKey: key, updatedAt: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

export const POST = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS },
  async ({ db, tenantUser, request }) => {
    const previous = await currentKey(db);
    const file = await readThumbnailUpload(request, WORKSPACE_LOGO_MAX_BYTES);

    let image: Buffer;
    try {
      image = await renderWorkspaceLogo(await file.arrayBuffer());
    } catch {
      throw unprocessable("That file could not be read as an image. Try a PNG or a JPEG.");
    }

    const key = workspaceLogoKeyFor(tenantUser.tenantId);
    const { error: uploadError } = await db.storage
      .from(WORKSPACE_LOGO_BUCKET)
      .upload(key, image, { contentType: "image/webp", upsert: false });
    if (uploadError) throw new Error(`Workspace logo upload failed: ${uploadError.message}`);

    try {
      await setKey(db, key);
    } catch (err) {
      // The row still names the old logo, so the new object is an orphan.
      await removeThumbnail(db.storage, key);
      throw err;
    }

    await removeThumbnail(db.storage, previous);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "tenant.logo_update",
      entityType: "tenant",
      entityId: tenantUser.tenantId,
    });

    return { logoUrl: workspaceLogoUrlFor(key) };
  }
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS },
  async ({ db, tenantUser }) => {
    const previous = await currentKey(db);
    await setKey(db, null);
    await removeThumbnail(db.storage, previous);

    if (previous) {
      await logAudit({
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        action: "tenant.logo_remove",
        entityType: "tenant",
        entityId: tenantUser.tenantId,
      });
    }

    return { logoUrl: null };
  }
);
