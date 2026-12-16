import { v4 as newId } from "uuid";
import { withTenant } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { sideEffect } from "@/lib/notifications";
import { processMentions } from "@/lib/mentions";
import { ISSUE_COMMENT_MAX, formatIssueNumber, issueHref } from "@/lib/issues";
import {
  ISSUE_COMMENT_COLUMNS,
  assertOpenForAdditions,
  loadIssue,
  tellAboutIssue,
} from "@/lib/issue-store";
import { z, nonEmptyString, uuid } from "@/lib/validation";

/**
 * Replying on an issue.
 *
 * Anyone with a session can reply: the reporter adding what the customer said
 * next, a second salesperson with the same complaint, the engineer asking
 * which serial number. A reply tells the reporter, the owner and everyone
 * already in the thread. An @mention is told as a mention, on top, which is
 * the way to pull in someone who is not in the thread yet.
 *
 * A closed issue takes no more replies. "It is still broken" is a reason to
 * reopen it, which puts the reply in the thread and the issue back in front
 * of someone.
 */

const ParamsSchema = z.object({ issueId: uuid });
const NewCommentSchema = z.object({
  body: nonEmptyString.max(ISSUE_COMMENT_MAX, `Keep it under ${ISSUE_COMMENT_MAX} characters`),
});

export const POST = withTenant(
  { params: ParamsSchema, body: NewCommentSchema },
  async ({ db, tenantUser, params, body }) => {
    const issue = await loadIssue(db, params.issueId);
    assertOpenForAdditions(issue);

    const text = body.body.trim();

    // Who is in the thread already, before this reply joins it.
    // lint-conventions-allow: unpaged-read — bounded by construction: the replies on one issue.
    const { data: earlier, error: earlierError } = await db
      .from("issue_comments")
      .select("authorId")
      .eq("issueId", issue.id)
      .is("deletedAt", null);
    if (earlierError) throw new Error(`Could not read the thread: ${earlierError.message}`);

    const { data: comment, error } = await db
      .from("issue_comments")
      .insert({
        id: newId(),
        issueId: issue.id,
        authorId: tenantUser.id,
        body: text,
        createdAt: new Date().toISOString(),
      })
      .select(ISSUE_COMMENT_COLUMNS)
      .single();
    if (error) throw new Error(`Could not reply: ${error.message}`);

    const thread = new Set<string>();
    if (issue.reporterId) thread.add(issue.reporterId);
    if (issue.ownerId) thread.add(issue.ownerId);
    for (const reply of (earlier ?? []) as { authorId: string | null }[]) {
      if (reply.authorId) thread.add(reply.authorId);
    }
    const told = [...thread];

    const name = tenantUser.fullName ?? "Someone";
    const label = formatIssueNumber(issue.number);

    await tellAboutIssue(
      tenantUser,
      issue,
      told,
      `${name} replied on ${label}: ${issue.title.slice(0, 60)}`,
      text.length > 160 ? `${text.slice(0, 157)}...` : text
    );
    await sideEffect(
      processMentions({
        tenantId: tenantUser.tenantId,
        mentionedById: tenantUser.id,
        mentionedByName: name,
        entityType: "issue_comment",
        entityId: comment.id,
        comment: text,
        link: issueHref(issue.id),
      }),
      `${label} reply mentions`
    );

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "issue.comment",
      entityType: "issue",
      entityId: issue.id,
      details: { number: issue.number, commentId: comment.id, told: told.length },
    });

    return comment;
  }
);
