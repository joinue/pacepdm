import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { EXIT_CRITERIA_MAX, LIST_NAME_MAX } from "@/lib/projects";
import { addItem, listItems } from "@/lib/project-store";
import { z, nonEmptyString, uuid } from "@/lib/validation";

/**
 * Stages — how far along a card is.
 *
 * A second list beside product lines, because a card stays in its product
 * line from start to finish and the column therefore shows no progress.
 * Every workspace starts with five (DEFAULT_PROJECT_STAGES) and renames,
 * reorders and archives them as it likes.
 *
 * A stage is not a state machine: any stage can move to any other and nothing
 * is gated, which is why none of this is in lib/status-flows.ts. `isDone`
 * marks a stage whose cards need no weekly update; `exitCriteria` is where a
 * workspace writes what leaving the stage takes and who signs it off.
 */

const ListQuerySchema = z.object({ archived: z.enum(["0", "1"]).optional() });

const AddSchema = z.object({
  name: nonEmptyString.max(LIST_NAME_MAX, `Keep the name to ${LIST_NAME_MAX} characters`),
  tone: z.string().optional(),
  exitCriteria: z.string().max(EXIT_CRITERIA_MAX).nullable().optional(),
  isDone: z.boolean().optional(),
  // The project type the stage belongs to. A stage is named and ordered
  // within its type, and cannot be moved to another afterwards.
  projectTypeId: uuid,
});

export const GET = withTenant(
  { permission: PERMISSIONS.PROJECT_VIEW, query: ListQuerySchema },
  async ({ db, query }) => ({
    stages: await listItems(db, "project_stages", query.archived === "1"),
  })
);

export const POST = withTenant(
  { permission: PERMISSIONS.PROJECT_CONFIGURE, body: AddSchema },
  async ({ db, tenantUser, body }) => addItem(db, tenantUser, "project_stages", body)
);
