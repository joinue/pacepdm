import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { LIST_NAME_MAX } from "@/lib/projects";
import { addItem, listItems } from "@/lib/project-store";
import { z, nonEmptyString } from "@/lib/validation";

/**
 * Project types — the kinds of work a board tracks, each with its own stages.
 *
 * A workspace names its own: a product, a design change, a manual. A type is
 * what decides which stages a project moves through and whether a move
 * between them has to name who approved it (`stageApproval`). Its stages are
 * the ordinary stage rows that point at it; see `/api/project-stages`.
 *
 * Reading needs `project.view`, the same as the board. Changing the list
 * needs `project.configure`.
 */

const ListQuerySchema = z.object({ archived: z.enum(["0", "1"]).optional() });

const AddSchema = z.object({
  name: nonEmptyString.max(LIST_NAME_MAX, `Keep the name to ${LIST_NAME_MAX} characters`),
  tone: z.string().optional(),
  stageApproval: z.boolean().optional(),
});

export const GET = withTenant(
  { permission: PERMISSIONS.PROJECT_VIEW, query: ListQuerySchema },
  async ({ db, query }) => ({
    types: await listItems(db, "project_types", query.archived === "1"),
  })
);

export const POST = withTenant(
  { permission: PERMISSIONS.PROJECT_CONFIGURE, body: AddSchema },
  async ({ db, tenantUser, body }) => addItem(db, tenantUser, "project_types", body)
);
