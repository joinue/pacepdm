import { withTenant } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { NAME_MAX_LENGTH, tidyName } from "@/lib/person-name";
import { z } from "@/lib/validation";

/** Tidied before it is measured: see `tidyName`. */
const Schema = z.object({
  fullName: z
    .string()
    .transform(tidyName)
    .pipe(
      z
        .string()
        .min(1, "Enter your name")
        .max(NAME_MAX_LENGTH, `Use ${NAME_MAX_LENGTH} characters or fewer`)
    ),
});

/**
 * The signed-in person's own member row. PATCH changes the one thing on it
 * that is theirs to change: the name the workspace sees.
 *
 * No permission and no id: the only row it can touch is the caller's. Role,
 * email and membership are an admin's to change, under /api/users.
 *
 * Until this existed nobody could correct a name once an invitation was
 * accepted, so a typo made by whoever sent the invite was permanent.
 */
export const PATCH = withTenant({ body: Schema }, async ({ db, tenantUser, body }) => {
  const previous = tenantUser.fullName ?? "";
  // Saving the name you already have changes nothing anyone can see.
  if (body.fullName === previous) return { fullName: previous };

  const { error } = await db
    .from("tenant_users")
    .update({ fullName: body.fullName, updatedAt: new Date().toISOString() })
    .eq("id", tenantUser.id);
  if (error) throw new Error(error.message);

  await logAudit({
    tenantId: tenantUser.tenantId,
    userId: tenantUser.id,
    action: "user.name_change",
    entityType: "user",
    entityId: tenantUser.id,
    details: { changes: { fullName: { from: previous, to: body.fullName } } },
  });

  return { fullName: body.fullName };
});
