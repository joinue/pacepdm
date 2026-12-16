import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { LIST_NAME_MAX } from "@/lib/projects";
import { archiveItem, editItem } from "@/lib/project-store";
import { z, nonEmptyString, uuid } from "@/lib/validation";

/**
 * Editing and archiving one project type.
 *
 * DELETE archives, and takes the type's stages with it. It is refused while
 * a live project is in one of those stages, and for the workspace's last
 * type: a project's type is its stage's, so a board with no type is a board
 * nothing can be added to.
 */

const ParamsSchema = z.object({ typeId: uuid });

const EditSchema = z
  .object({
    name: nonEmptyString
      .max(LIST_NAME_MAX, `Keep the name to ${LIST_NAME_MAX} characters`)
      .optional(),
    tone: z.string().optional(),
    sortOrder: z.number().int().min(0).optional(),
    stageApproval: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No changes specified" });

export const PATCH = withTenant(
  { permission: PERMISSIONS.PROJECT_CONFIGURE, body: EditSchema, params: ParamsSchema },
  async ({ db, tenantUser, params, body }) =>
    editItem(db, tenantUser, "project_types", params.typeId, body)
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.PROJECT_CONFIGURE, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    await archiveItem(db, tenantUser, "project_types", params.typeId);
  }
);
