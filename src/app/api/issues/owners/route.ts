import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { issueManagers } from "@/lib/issue-store";

/**
 * GET /api/issues/owners: the people an issue can be given to. Everyone
 * active who holds `issue.manage`, by name, for the owner picker.
 *
 * Found by permission and never by a role's name: a workspace makes its own
 * roles. Only someone who can manage issues needs the list, so only they get
 * it.
 */
export const GET = withTenant({ permission: PERMISSIONS.ISSUE_MANAGE }, async ({ db }) => {
  return { people: await issueManagers(db) };
});
