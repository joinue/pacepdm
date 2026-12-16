import { withTenant, conflict, serverError } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { lockingEcoForFile, ecoLockMessage } from "@/lib/eco-content-lock";
import { changedSinceRelease, releasedRevisionOf } from "@/lib/file-revision";
import { loadFile } from "@/lib/folder-access-guards";
import { RELEASED_STATE, isObsoleteState, isReleasedState } from "@/lib/lifecycle-states";
import { log } from "@/lib/log";
import { notifyReopenCancelled, sideEffect } from "@/lib/notifications";
import { pendingApprovalRefusal } from "@/lib/pending-approval";
import { PERMISSIONS } from "@/lib/permissions";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ fileId: uuid });

/**
 * POST /api/files/[fileId]/cancel-revision: take back a reopen nothing was
 * done with.
 *
 * A released file reopened by mistake used to have one way out: check
 * something in and release it, which leaves an empty revision on the record.
 * While nothing has been checked in since the release the file still holds
 * exactly what was released, so it can simply be Released again, at the
 * revision it was released at. No approval is asked for: nothing new is being
 * released.
 *
 * Refused once a version has been checked in. From then on there is a change,
 * and it goes through release like any other.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.FILE_TRANSITION, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const file = (await loadFile(db, tenantUser, params.fileId, "edit")) as {
      id: string;
      name: string;
      revision: string;
      currentVersion: number;
      releasedVersion?: number | null;
      releasedAt?: string | null;
      lifecycleState: string;
      isCheckedOut: boolean;
      folderId: string | null;
    };

    if (isReleasedState(file.lifecycleState) || isObsoleteState(file.lifecycleState)) {
      throw conflict(`${file.name} is ${file.lifecycleState}: there is no reopen to cancel.`);
    }
    if (file.releasedVersion == null) {
      throw conflict(`${file.name} has never been released, so there is no reopen to cancel.`);
    }
    if (changedSinceRelease(file)) {
      throw conflict(
        `A version has been checked in since ${file.name} was reopened, so the reopen can no ` +
          `longer be cancelled. Release the new revision, or restore the released version.`
      );
    }
    if (file.isCheckedOut) {
      throw conflict("Undo the checkout before cancelling the reopen.");
    }
    const pending = await pendingApprovalRefusal(tenantUser.tenantId, params.fileId, "changed");
    if (pending) throw conflict(pending);
    const lockingEco = await lockingEcoForFile(tenantUser.tenantId, params.fileId);
    if (lockingEco) {
      throw conflict(ecoLockMessage(lockingEco, "This file", "put back to Released"));
    }

    // The revision it was released at. A file reopened before the letter
    // stopped moving at the reopen is put back to it as well.
    const releasedRevision = (await releasedRevisionOf(db, file)) ?? file.revision;

    const { error } = await db
      .from("files")
      .update({
        lifecycleState: RELEASED_STATE,
        isFrozen: true,
        revision: releasedRevision,
        updatedAt: new Date().toISOString(),
      })
      .eq("id", params.fileId)
      .eq("currentVersion", file.currentVersion);
    if (error) throw serverError("The reopen was not cancelled.", error);

    // Entering Released stamps "released at" with now. This is the same
    // release as before, so its date is put back. Not fatal: the file is
    // correctly Released either way, only its date would read as today.
    if (file.releasedAt) {
      const { error: dateError } = await db
        .from("files")
        .update({ releasedAt: file.releasedAt })
        .eq("id", params.fileId);
      if (dateError) {
        log.warn("Could not restore the release date after cancelling a reopen", {
          tenantId: tenantUser.tenantId,
          fileId: params.fileId,
          route: "POST /api/files/[fileId]/cancel-revision",
        });
      }
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "file.reopen_cancelled",
      entityType: "file",
      entityId: params.fileId,
      details: { name: file.name, revision: releasedRevision, version: file.currentVersion },
    });

    await sideEffect(
      notifyReopenCancelled({
        tenantId: tenantUser.tenantId,
        fileId: params.fileId,
        fileName: file.name,
        folderId: file.folderId,
        revision: releasedRevision,
        actorId: tenantUser.id,
        actorFullName: tenantUser.fullName ?? tenantUser.email ?? "Someone",
      }),
      `notify about the cancelled reopen of file ${params.fileId}`
    );

    return { success: true, newState: RELEASED_STATE, revision: releasedRevision };
  }
);
