import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { LIST_NAME_MAX } from "@/lib/projects";
import { archiveItem, editItem } from "@/lib/project-store";
import { z, nonEmptyString, uuid } from "@/lib/validation";

/**
 * Renaming, recolouring, reordering and archiving one product line.
 *
 * DELETE archives. A line is never destroyed — old cards and the audit log
 * still point at it — and one that live cards are still in is refused with a
 * 409 that says how many, so the cards are moved rather than orphaned.
 */

const ParamsSchema = z.object({ lineId: uuid });

const EditSchema = z
  .object({
    name: nonEmptyString
      .max(LIST_NAME_MAX, `Keep the name to ${LIST_NAME_MAX} characters`)
      .optional(),
    tone: z.string().optional(),
    sortOrder: z.number().int().min(0).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No changes specified" });

export const PATCH = withTenant(
  { permission: PERMISSIONS.PROJECT_CONFIGURE, body: EditSchema, params: ParamsSchema },
  async ({ db, tenantUser, params, body }) =>
    editItem(db, tenantUser, "product_lines", params.lineId, body)
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.PROJECT_CONFIGURE, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    await archiveItem(db, tenantUser, "product_lines", params.lineId);
  }
);
