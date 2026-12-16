import { withTenant, forbidden, notFound } from "@/lib/api-route";
import { hasPermission } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { ISSUE_COMMENT_MAX } from "@/lib/issues";
import { ISSUE_COMMENT_COLUMNS, loadIssue } from "@/lib/issue-store";
import { z, nonEmptyString, uuid } from "@/lib/validation";
import type { ScopedDb } from "@/lib/tenant-db";

/**
 * Editing and withdrawing a reply on an issue: the rules a reply on an
 * update has. An edit is marked and a withdrawal is a soft delete, because
 * people argue from the thread. Only the author edits their words; the author
 * or an admin withdraws.
 */

const ParamsSchema = z.object({ issueId: uuid, commentId: uuid });
const EditSchema = z.object({
  body: nonEmptyString.max(ISSUE_COMMENT_MAX, `Keep it under ${ISSUE_COMMENT_MAX} characters`),
});

async function loadComment(db: ScopedDb, params: { issueId: string; commentId: string }) {
  // The issue first: a reply on a withdrawn issue is not there either.
  const issue = await loadIssue(db, params.issueId);
  const { data: comment } = await db
    .from("issue_comments")
    .select("id, issueId, authorId")
    .eq("id", params.commentId)
    .eq("issueId", issue.id)
    .is("deletedAt", null)
    .maybeSingle();
  if (!comment) throw notFound("That reply is no longer in the thread");
  return { issue, comment: comment as { id: string; issueId: string; authorId: string | null } };
}

export const PATCH = withTenant(
  { body: EditSchema, params: ParamsSchema },
  async ({ db, tenantUser, params, body }) => {
    const { issue, comment } = await loadComment(db, params);
    if (comment.authorId !== tenantUser.id) {
      throw forbidden("Only the person who wrote a reply can edit it.");
    }

    const { data: updated, error } = await db
      .from("issue_comments")
      .update({ body: body.body.trim(), editedAt: new Date().toISOString() })
      .eq("id", comment.id)
      .select(ISSUE_COMMENT_COLUMNS)
      .single();
    if (error) throw new Error(`Could not edit the reply: ${error.message}`);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "issue.comment_edit",
      entityType: "issue",
      entityId: issue.id,
      details: { number: issue.number, commentId: comment.id },
    });

    return updated;
  }
);

export const DELETE = withTenant(
  { params: ParamsSchema },
  async ({ db, tenantUser, params, permissions }) => {
    const { issue, comment } = await loadComment(db, params);
    const isAdmin = hasPermission(permissions, "*");
    if (comment.authorId !== tenantUser.id && !isAdmin) {
      throw forbidden("Only the person who wrote a reply, or an admin, can withdraw it.");
    }

    const { error } = await db
      .from("issue_comments")
      .update({ deletedAt: new Date().toISOString() })
      .eq("id", comment.id);
    if (error) throw new Error(`Could not withdraw the reply: ${error.message}`);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "issue.comment_withdraw",
      entityType: "issue",
      entityId: issue.id,
      details: {
        number: issue.number,
        commentId: comment.id,
        wasAuthor: comment.authorId === tenantUser.id,
      },
    });

    return { success: true };
  }
);
