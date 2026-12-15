import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { LIST_NAME_MAX } from "@/lib/projects";
import { addItem, listItems } from "@/lib/project-store";
import { z, nonEmptyString } from "@/lib/validation";

/**
 * Product lines — the project board's columns.
 *
 * A real list rather than names typed onto a board, so that a rename is not a
 * delete and parts or files can point at a line later. Each workspace keeps
 * its own; nothing here knows what any company's lines are.
 *
 * Reading needs `project.view`, the same as the board. Changing the list
 * needs `project.configure`.
 */

const ListQuerySchema = z.object({ archived: z.enum(["0", "1"]).optional() });

const AddSchema = z.object({
  name: nonEmptyString.max(LIST_NAME_MAX, `Keep the name to ${LIST_NAME_MAX} characters`),
  tone: z.string().optional(),
});

export const GET = withTenant(
  { permission: PERMISSIONS.PROJECT_VIEW, query: ListQuerySchema },
  async ({ db, query }) => ({
    lines: await listItems(db, "product_lines", query.archived === "1"),
  })
);

export const POST = withTenant(
  { permission: PERMISSIONS.PROJECT_CONFIGURE, body: AddSchema },
  async ({ db, tenantUser, body }) => addItem(db, tenantUser, "product_lines", body)
);
