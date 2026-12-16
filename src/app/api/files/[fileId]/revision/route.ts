import { withTenant, badRequest, conflict, serverError } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { loadFile } from "@/lib/folder-access-guards";
import { isObsoleteState, isReleasedState } from "@/lib/lifecycle-states";
import { pendingApprovalRefusal } from "@/lib/pending-approval";
import { PERMISSIONS } from "@/lib/permissions";
import { startingRevisionProblem } from "@/lib/revision";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ fileId: uuid });
const BodySchema = z.object({ revision: z.string().trim().min(1).max(12) });

/**
 * PUT /api/files/[fileId]/revision: correct the revision of a file that has
 * never been released.
 *
 * Every upload used to start at A, so a drawing brought in from elsewhere at
 * Rev D was wrong from the first day with no way to fix it. An admin can set
 * the letter while the file is still work in progress and nothing has been
 * released under the old one. After a first release the letter is part of the
 * record and only moves the way revisions move.
 *
 * Every version of the file is relabelled with it: before a first release all
 * of them were checked in under the one starting letter.
 */
export const PUT = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, params: ParamsSchema, body: BodySchema },
  async ({ db, tenantUser, params, body }) => {
    const file = (await loadFile(db, tenantUser, params.fileId, "edit")) as {
      name: string;
      revision: string;
      lifecycleState: string;
      releasedVersion?: number | null;
      isCheckedOut: boolean;
    };

    const problem = startingRevisionProblem(body.revision);
    if (problem) throw badRequest(problem);

    if (
      isReleasedState(file.lifecycleState) ||
      isObsoleteState(file.lifecycleState) ||
      file.releasedVersion != null
    ) {
      throw conflict(
        `${file.name} has been released, so its revision is part of the record and cannot be ` +
          `corrected. It moves to the next revision when the file is reopened.`
      );
    }
    if (file.isCheckedOut) {
      throw conflict("Check the file in before correcting its revision.");
    }
    const pending = await pendingApprovalRefusal(
      tenantUser.tenantId,
      params.fileId,
      "given a different revision"
    );
    if (pending) throw conflict(pending);

    if (body.revision === file.revision) return { revision: file.revision };

    const { error } = await db
      .from("files")
      .update({ revision: body.revision, updatedAt: new Date().toISOString() })
      .eq("id", params.fileId);
    if (error) throw serverError("The revision was not changed.", error);

    // lint-conventions-allow: child-table-direct-query — keyed on the file
    // loadFile resolved through the scoped client.
    const { error: versionsError } = await db
      .from("file_versions")
      .update({ revision: body.revision })
      .eq("fileId", params.fileId);
    if (versionsError) {
      throw serverError(
        `The file is now Rev ${body.revision}, but its versions still say Rev ${file.revision}. ` +
          `Correct the revision again to finish.`,
        versionsError
      );
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "file.revision_corrected",
      entityType: "file",
      entityId: params.fileId,
      details: { name: file.name, fromRevision: file.revision, toRevision: body.revision },
    });

    return { revision: body.revision };
  }
);
