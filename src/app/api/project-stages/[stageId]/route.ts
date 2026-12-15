import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { EXIT_CRITERIA_MAX, LIST_NAME_MAX } from "@/lib/projects";
import { archiveItem, editItem } from "@/lib/project-store";
import { z, nonEmptyString, uuid } from "@/lib/validation";

/**
 * Editing and archiving one stage.
 *
 * DELETE archives, and is refused while live cards are in the stage or when
 * it is the board's last one: a card cannot be without a stage, so a board
 * with none is a board nothing can be added to.
 */

const ParamsSchema = z.object({ stageId: uuid });

const EditSchema = z
  .object({
    name: nonEmptyString
      .max(LIST_NAME_MAX, `Keep the name to ${LIST_NAME_MAX} characters`)
      .optional(),
    tone: z.string().optional(),
    sortOrder: z.number().int().min(0).optional(),
    exitCriteria: z.string().max(EXIT_CRITERIA_MAX).nullable().optional(),
    isDone: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No changes specified" });

export const PATCH = withTenant(
  { permission: PERMISSIONS.PROJECT_CONFIGURE, body: EditSchema, params: ParamsSchema },
  async ({ db, tenantUser, params, body }) =>
    editItem(db, tenantUser, "project_stages", params.stageId, body)
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.PROJECT_CONFIGURE, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    await archiveItem(db, tenantUser, "project_stages", params.stageId);
  }
);
