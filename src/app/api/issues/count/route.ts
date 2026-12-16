import { withTenant } from "@/lib/api-route";
import { ISSUE_CLOSED_STATUSES } from "@/lib/status-flows";
import type { IssueTab } from "@/lib/issues";

/**
 * GET /api/issues/count: how many issues are on each tab.
 *
 * Five `head: true` counts and no rows. The tabs render a number, so the
 * endpoint returns a number (`/api/approvals/count` is the reference). Each
 * tab filters on stored columns for this reason: "In progress" depends on
 * linked work in two other tables, and is a label on a row, not a tab.
 */
export const GET = withTenant({}, async ({ db, tenantUser }) => {
  const live = () =>
    db.from("issues").select("id", { count: "exact", head: true }).is("deletedAt", null);

  const [fresh, handled, closed, reported, assigned] = await Promise.all([
    live().eq("status", "OPEN"),
    live().eq("status", "ACKNOWLEDGED"),
    live().in("status", [...ISSUE_CLOSED_STATUSES]),
    live().eq("reporterId", tenantUser.id),
    live().eq("ownerId", tenantUser.id).in("status", ["OPEN", "ACKNOWLEDGED"]),
  ]);

  for (const result of [fresh, handled, closed, reported, assigned]) {
    if (result.error) throw new Error(`Could not count the issues: ${result.error.message}`);
  }

  const counts: Record<IssueTab, number> = {
    new: fresh.count ?? 0,
    handled: handled.count ?? 0,
    closed: closed.count ?? 0,
    reported: reported.count ?? 0,
    assigned: assigned.count ?? 0,
  };
  return counts;
});
