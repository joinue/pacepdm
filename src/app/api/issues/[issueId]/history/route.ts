import { withTenant } from "@/lib/api-route";
import { loadIssue } from "@/lib/issue-store";
import { loadRecordHistory } from "@/lib/record-history";
import { HistoryQuerySchema } from "@/lib/record-history-query";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ issueId: uuid });

/**
 * GET /api/issues/[issueId]/history: what happened to this issue, newest
 * first: who picked it up and when, what was linked to it, how it was closed
 * and whether it came back.
 *
 * Needs a session and nothing more, like the issue itself
 * (docs/decisions/record-history.md). The issue is resolved through the
 * scoped client first, so another tenant's id is a 404. A linked project is
 * never named here: the history is open to everyone and the board is not.
 */
export const GET = withTenant(
  { params: ParamsSchema, query: HistoryQuerySchema },
  async ({ db, params, query }) => {
    const issue = await loadIssue(db, params.issueId);
    return loadRecordHistory(db, { type: "issue", id: issue.id }, query);
  }
);
