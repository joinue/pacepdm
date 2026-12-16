import { withTenant, unprocessable, type TenantUser } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { renderAvatar } from "@/lib/avatar-image";
import { AVATAR_BUCKET, AVATAR_MAX_BYTES, avatarKeyFor, avatarUrlFor } from "@/lib/avatars";
import { readThumbnailUpload, removeThumbnail } from "@/lib/thumbnails";

/**
 * The signed-in person's own profile picture: POST sets it, DELETE clears it.
 *
 * No permission is declared and no id is taken: the only row either method
 * can touch is the caller's, so there is nobody to be allowed or refused.
 *
 * The upload is never stored as it arrives. `renderAvatar` re-encodes it to a
 * small square WebP, and that is what goes into the bucket. See
 * `src/lib/avatars.ts` for where, and how the browser asks for it back.
 */

/** The key on the caller's row, as the session read it at the start of this request. */
function currentKey(tenantUser: TenantUser): string | null {
  return typeof tenantUser.avatarKey === "string" ? tenantUser.avatarKey : null;
}

export const POST = withTenant({}, async ({ db, tenantUser, request }) => {
  const file = await readThumbnailUpload(request, AVATAR_MAX_BYTES);

  let image: Buffer;
  try {
    image = await renderAvatar(await file.arrayBuffer());
  } catch {
    // The type on the form said image; the bytes did not.
    throw unprocessable("That file could not be read as an image. Try a PNG or a JPEG.");
  }

  const key = avatarKeyFor(tenantUser.tenantId, tenantUser.id);
  const { error: uploadError } = await db.storage
    .from(AVATAR_BUCKET)
    .upload(key, image, { contentType: "image/webp", upsert: false });
  if (uploadError) throw new Error(`Profile picture upload failed: ${uploadError.message}`);

  const { error } = await db
    .from("tenant_users")
    .update({ avatarKey: key, updatedAt: new Date().toISOString() })
    .eq("id", tenantUser.id);
  if (error) {
    // The row still names the old picture, so the new object is an orphan.
    await removeThumbnail(db.storage, key);
    throw new Error(error.message);
  }

  await removeThumbnail(db.storage, currentKey(tenantUser));

  await logAudit({
    tenantId: tenantUser.tenantId,
    userId: tenantUser.id,
    action: "user.avatar_update",
    entityType: "user",
    entityId: tenantUser.id,
  });

  return { avatarUrl: avatarUrlFor(key) };
});

export const DELETE = withTenant({}, async ({ db, tenantUser }) => {
  const { error } = await db
    .from("tenant_users")
    .update({ avatarKey: null, updatedAt: new Date().toISOString() })
    .eq("id", tenantUser.id);
  if (error) throw new Error(error.message);

  const previous = currentKey(tenantUser);
  await removeThumbnail(db.storage, previous);

  // Clearing a picture that was never set changes nothing anyone can see.
  if (previous) {
    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "user.avatar_remove",
      entityType: "user",
      entityId: tenantUser.id,
    });
  }

  return { avatarUrl: null };
});
