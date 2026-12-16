import { v4 as newId } from "uuid";
import { withTenant, conflict, forbidden } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import { ISSUE_COMMENT_MAX, formatIssueNumber } from "@/lib/issues";
import {
  ISSUE_COLUMNS,
  ISSUE_COMMENT_COLUMNS,
  loadIssue,
  ownerOrManagers,
  tellAboutIssue,
} from "@/lib/issue-store";
import { issueIsClosed } from "@/lib/status-flows";
import { z, nonEmptyString, uuid } from "@/lib/validation";

/**
 * POST /api/issues/[issueId]/reopen: a closed issue is not actually done.
 *
 * Two different people may say so: the person who reported it, who is the
 * one who knows whether the customer is still unhappy, and anyone who can
 * manage issues. That is why this handler reads the permission list itself
 * instead of declaring one, as the Updates feed does for project names.
 *
 * It needs a reason, which becomes a reply in the thread, so whoever picks
 * the issue back up reads why right under the resolution it answers.
 *
 * It lands back with its owner when they are still here and can still manage
 * issues. Otherwise it goes back to the queue with no owner, and everyone
 * who can manage issues is told, so a reopened issue is never left with
 * someone who has gone.
 */

const ParamsSchema = z.object({ issueId: uuid });
const ReopenSchema = z.object({
  reason: nonEmptyString.max(ISSUE_COMMENT_MAX, `Keep it under ${ISSUE_COMMENT_MAX} characters`),
});

export const POST = withTenant(
  { params: ParamsSchema, body: ReopenSchema },
  async ({ db, tenantUser, permissions, params, body }) => {
    const issue = await loadIssue(db, params.issueId);
    const label = formatIssueNumber(issue.number);

    const isReporter = issue.reporterId === tenantUser.id;
    if (!isReporter && !hasPermission(permissions, PERMISSIONS.ISSUE_MANAGE)) {
      throw forbidden(
        "Only the person who reported an issue, or someone who manages issues, can reopen it."
      );
    }
    if (!issueIsClosed(issue.status)) throw conflict(`${label} is not closed.`);

    const audience = await ownerOrManagers(db, issue);
    const now = new Date().toISOString();

    const { data: updated, error } = await db
      .from("issues")
      .update({
        status: audience.ownerStands ? "ACKNOWLEDGED" : "OPEN",
        ownerId: audience.ownerStands ? issue.ownerId : null,
        resolution: null,
        closedAt: null,
        updatedAt: now,
      })
      .eq("id", issue.id)
      .select(ISSUE_COLUMNS)
      .single();
    if (error) throw new Error(`Could not reopen the issue: ${error.message}`);

    // The reason, in the thread. The issue is already open again, so a
    // failure here costs the note and not the reopening; the reason is in the
    // audit row below either way.
    const { data: comment, error: commentError } = await db
      .from("issue_comments")
      .insert({
        id: newId(),
        issueId: issue.id,
        authorId: tenantUser.id,
        body: body.reason,
        createdAt: now,
      })
      .select(ISSUE_COMMENT_COLUMNS)
      .single();

    await tellAboutIssue(
      tenantUser,
      issue,
      audience.ids,
      `${label} was reopened`,
      `${tenantUser.fullName ?? "Someone"}: ${
        body.reason.length > 160 ? `${body.reason.slice(0, 157)}...` : body.reason
      }`
    );

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "issue.reopen",
      entityType: "issue",
      entityId: issue.id,
      details: {
        number: issue.number,
        title: issue.title,
        reason: body.reason,
        from: issue.status,
        // What it was closed with, so the history keeps the answer that was
        // found wanting.
        ...(issue.resolution ? { resolution: issue.resolution } : {}),
        backToOwner: audience.ownerStands,
      },
    });

    return { issue: updated, comment: commentError ? null : comment };
  }
);
