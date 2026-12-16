import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { issueCountsByProject } from "@/lib/issue-store";

/**
 * GET /api/issues/link-counts: how many issues each project answers, for the
 * project board's "from 3 issues" marker, in one call for the whole board.
 *
 * Under `/api/issues` and not `/api/projects` on purpose: a workspace that
 * switches Issues off closes this with the rest of the section, and the board
 * shows no marker. It needs `project.view` because its keys are project ids.
 */
export const GET = withTenant({ permission: PERMISSIONS.PROJECT_VIEW }, async ({ db }) => {
  return { projects: await issueCountsByProject(db) };
});
