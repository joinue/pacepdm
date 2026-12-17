import { reviewStateRefusal } from "@/lib/file-review-lock";
import { withTenant, conflict, serverError } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { loadFile } from "@/lib/folder-access-guards";
import { fileChangeRefusal } from "@/lib/eco-content-lock";
import { z, uuid } from "@/lib/validation";
import type { ScopedDb } from "@/lib/tenant-db";

const ParamsSchema = z.object({ fileId: uuid });

export const POST = withTenant(
  { permission: PERMISSIONS.FILE_CHECKOUT, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const file = await loadFile(db, tenantUser, params.fileId, "edit");

    if (file.isFrozen) {
      throw conflict("Cannot check out a frozen/released file. Revise it first.");
    }
    if (file.isCheckedOut) {
      throw conflict("File is already checked out");
    }
    // A checkout open when the approval completes leaves the file frozen and
    // checked out at once, which nothing but SQL could undo. See
    // lib/pending-approval.ts.
    const refusal = await fileChangeRefusal(tenantUser.tenantId, params.fileId, "checked out");
    if (refusal) throw conflict(refusal);

    // In review: what is being looked at must be what gets released.
    const inReview = await reviewStateRefusal(file, "checked out");
    if (inReview) throw conflict(inReview);

    const now = new Date().toISOString();
    // The checks above read the file; this write must only land if it still
    // matches what they read. Updated by id alone, two people who both saw a
    // free file both got the lock: the second took it silently, and the
    // first was left with work that check-in then refused.
    const { data: updated, error } = await db
      .from("files")
      .update({
        isCheckedOut: true,
        checkedOutById: tenantUser.id,
        checkedOutAt: now,
        updatedAt: now,
      })
      .eq("id", params.fileId)
      .eq("isCheckedOut", false)
      .eq("isFrozen", false)
      .select()
      .maybeSingle();
    if (error) throw serverError("The file could not be checked out. Nothing was changed.", error);
    if (!updated) throw conflict(await lostRaceMessage(db, params.fileId));

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "file.checkout",
      entityType: "file",
      entityId: params.fileId,
      details: { name: file.name },
    });

    return updated;
  }
);

/** Why the guarded update matched nothing: someone checked it out, or it was frozen, in between. */
async function lostRaceMessage(db: ScopedDb, fileId: string): Promise<string> {
  const { data } = await db
    .from("files")
    .select("isFrozen, checkedOutBy:tenant_users!files_checkedOutById_fkey(fullName)")
    .eq("id", fileId)
    .maybeSingle();
  const row = data as { isFrozen?: boolean; checkedOutBy?: { fullName?: string } | null } | null;
  if (row?.isFrozen) return "This file was released a moment ago, so it cannot be checked out.";
  const who = row?.checkedOutBy?.fullName;
  return who ? `${who} checked this file out a moment ago.` : "File is already checked out";
}
