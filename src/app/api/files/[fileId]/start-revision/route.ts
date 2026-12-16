import { withTenant, conflict } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { z, uuid, optionalString } from "@/lib/validation";
import { loadFile } from "@/lib/folder-access-guards";
import { findReopenTransition, transitionFile } from "@/lib/file-transition";
import { isReleasedState } from "@/lib/lifecycle-states";

const ParamsSchema = z.object({ fileId: uuid });
const BodySchema = z.object({
  /** Why the released file is being reopened. Required unless an ECO is named. */
  reason: optionalString,
  /** The draft ECO this revision is for. Its number and title stand in for a reason. */
  ecoId: uuid.optional(),
});

/**
 * POST /api/files/[fileId]/start-revision: reopen a released file for its
 * next revision.
 *
 * The same act as choosing the reopen transition under Change State, without
 * the caller having to know that transition's id: the vault's "Start a
 * revision" and an ECO's "Start revision" both call this. It finds the
 * transition out of Released in the file's own lifecycle and runs
 * `transitionFile`, so every rule there applies: the reason, the workspace's
 * "only from an ECO" setting, the approval workflow if the transition has
 * one, the audit row and the notification.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.FILE_TRANSITION, params: ParamsSchema, body: BodySchema },
  async ({ db, tenantUser, params, body, request }) => {
    const file = (await loadFile(
      db,
      tenantUser,
      params.fileId,
      "edit",
      "id, name, folderId, lifecycleId, lifecycleState, deletedAt"
    )) as { name: string; lifecycleId: string | null; lifecycleState: string };

    if (!isReleasedState(file.lifecycleState)) {
      throw conflict(
        `"${file.name}" is ${file.lifecycleState}, not Released, so there is no released ` +
          `revision to start the next one from.`
      );
    }
    const transitionId = await findReopenTransition(db, file.lifecycleId);
    if (!transitionId) {
      throw conflict(
        `This file's lifecycle has no transition from Released back to work in progress, so ` +
          `it cannot be reopened. An admin can add one under Admin → Lifecycle.`
      );
    }

    return transitionFile({
      db,
      tenantUser,
      fileId: params.fileId,
      transitionId,
      reason: body.reason ?? null,
      ecoId: body.ecoId ?? null,
      idempotencyKey: request.headers.get("idempotency-key") || undefined,
    });
  }
);
