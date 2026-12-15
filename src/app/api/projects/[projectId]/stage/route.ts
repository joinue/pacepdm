import { withTenant, badRequest } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { changeStage, loadProject } from "@/lib/project-store";
import { z, nonEmptyString, uuid } from "@/lib/validation";

/**
 * Moving a card to another stage.
 *
 * Its own route because a stage move carries something no other edit does:
 * who is said to have approved it. That is recorded, not enforced — any stage
 * can move to any other — and the person named is told, so the record is one
 * they can contradict (docs/plans/project-board.md, 1.3).
 */

const ParamsSchema = z.object({ projectId: uuid });

const MoveSchema = z.object({
  stageId: uuid,
  approvedById: nonEmptyString,
});

export const POST = withTenant(
  { permission: PERMISSIONS.PROJECT_EDIT, body: MoveSchema, params: ParamsSchema },
  async ({ db, tenantUser, params, body }) => {
    const project = await loadProject(db, tenantUser, params.projectId);
    if (project.archivedAt) {
      throw badRequest("This project is archived. Restore it before moving it.");
    }
    return changeStage(db, tenantUser, project, body.stageId, body.approvedById);
  }
);
