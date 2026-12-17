import { withTenant, badRequest } from "@/lib/api-route";
import { tellIssueOwnersOfStageMove } from "@/lib/issue-store";
import { sideEffect } from "@/lib/notifications";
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
 *
 * Whether an approver has to be named is the choice of the project type the
 * stage belongs to (1.11), so the body cannot require one: the store refuses
 * a move that needs an approver and has none. The stage may be another
 * type's, which is how a project changes type.
 */

const ParamsSchema = z.object({ projectId: uuid });

const MoveSchema = z.object({
  stageId: uuid,
  approvedById: nonEmptyString.nullable().optional(),
});

export const POST = withTenant(
  { permission: PERMISSIONS.PROJECT_EDIT, body: MoveSchema, params: ParamsSchema },
  async ({ db, tenantUser, params, body }) => {
    const project = await loadProject(db, tenantUser, params.projectId);
    if (project.archivedAt) {
      throw badRequest("This project is archived. Restore it before moving it.");
    }
    const moved = await changeStage(
      db,
      tenantUser,
      project,
      body.stageId,
      body.approvedById ?? null
    );

    // Reaching a finished stage asks whoever owns an issue this project
    // answers whether it is solved. Nothing is closed for them.
    await sideEffect(
      tellIssueOwnersOfStageMove({
        tenantId: tenantUser.tenantId,
        actorId: tenantUser.id,
        projectId: project.id,
        fromStageId: project.stageId,
        toStageId: body.stageId,
      }),
      `tell issue owners that project ${project.id} changed stage`
    );
    return moved;
  }
);
