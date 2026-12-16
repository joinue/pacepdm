import { withTenant, badRequest, conflict } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { PERMISSIONS } from "@/lib/permissions";
import { ISSUE_RESOLUTION_MAX, formatIssueNumber } from "@/lib/issues";
import { ISSUE_COLUMNS, loadIssue, takeOn, tellAboutIssue } from "@/lib/issue-store";
import { issueCanTransition, issueIsClosed } from "@/lib/status-flows";
import { z, optionalString, uuid } from "@/lib/validation";

/**
 * POST /api/issues/[issueId]/status: take an issue on, or close it.
 *
 *   ACKNOWLEDGED  someone has it. The caller becomes the owner unless they
 *                 name another; the reporter is told who.
 *   RESOLVED      the problem is dealt with.
 *   WONT_FIX      it will not be, and here is why.
 *
 * Closing needs a resolution: one sentence, and it is the sentence the
 * reporter is sent. An issue closed without a word is the thing that teaches
 * people to stop reporting.
 *
 * Reopening is not here. Two different people may do it, so it has its own
 * route (`reopen`).
 */

const ParamsSchema = z.object({ issueId: uuid });

const StatusSchema = z.object({
  to: z.enum(["ACKNOWLEDGED", "RESOLVED", "WONT_FIX"]),
  resolution: optionalString,
  /** For ACKNOWLEDGED: who owns it, when that is not the caller. */
  ownerId: uuid.optional(),
});

export const POST = withTenant(
  { permission: PERMISSIONS.ISSUE_MANAGE, params: ParamsSchema, body: StatusSchema },
  async ({ db, tenantUser, params, body }) => {
    const issue = await loadIssue(db, params.issueId);
    const label = formatIssueNumber(issue.number);

    if (issueIsClosed(issue.status)) {
      throw conflict(`${label} is closed. Reopen it first.`);
    }
    if (!issueCanTransition(issue.status, body.to)) {
      throw conflict(`${label} has already been picked up.`);
    }

    if (body.to === "ACKNOWLEDGED") {
      return takeOn(db, tenantUser, issue, body.ownerId ?? tenantUser.id);
    }

    const resolution = body.resolution?.trim() ?? "";
    if (!resolution) {
      throw badRequest(
        body.to === "RESOLVED"
          ? "Say what was done. The person who reported it is sent this."
          : "Say why it will not be fixed. The person who reported it is sent this.",
        { field: "resolution" }
      );
    }
    if (resolution.length > ISSUE_RESOLUTION_MAX) {
      throw badRequest(`Keep it under ${ISSUE_RESOLUTION_MAX} characters.`, {
        field: "resolution",
      });
    }

    const now = new Date().toISOString();
    const { data: updated, error } = await db
      .from("issues")
      .update({
        status: body.to,
        resolution,
        closedAt: now,
        updatedAt: now,
        // Whoever closes an issue nobody owned is the one to ask about it.
        ownerId: issue.ownerId ?? tenantUser.id,
      })
      .eq("id", issue.id)
      .select(ISSUE_COLUMNS)
      .single();
    if (error) throw new Error(`Could not close the issue: ${error.message}`);

    await tellAboutIssue(
      tenantUser,
      issue,
      [issue.reporterId],
      body.to === "RESOLVED" ? `${label} is resolved` : `${label} was closed: won't fix`,
      resolution
    );

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: body.to === "RESOLVED" ? "issue.resolve" : "issue.wont_fix",
      entityType: "issue",
      entityId: issue.id,
      details: { number: issue.number, title: issue.title, resolution },
    });

    return updated;
  }
);
