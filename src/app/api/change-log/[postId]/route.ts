import { withTenant, badRequest, forbidden, notFound } from "@/lib/api-route";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { POST_COLUMNS, POST_MAX_LENGTH, postLines } from "@/lib/change-log";
import { linkableProject } from "@/lib/project-store";
import { z, nonEmptyString, uuid } from "@/lib/validation";

/**
 * Editing and withdrawing a post.
 *
 * People argue from this feed, so an edit is marked (`editedAt`, shown beside
 * the post) and a withdrawal is a soft delete: the row and its attachments
 * stay, the feed stops showing it. Only the author edits their own words;
 * an admin can withdraw anyone's, which is the usual "someone posted customer
 * pricing" case.
 *
 * Which project a post is about is the author's to set, change or remove as
 * well. That is filing, not wording: it does not mark the post as edited.
 */

const ParamsSchema = z.object({ postId: uuid });
const EditSchema = z.object({
  body: nonEmptyString
    .max(POST_MAX_LENGTH, `Keep it under ${POST_MAX_LENGTH} characters`)
    .optional(),
  /** A project's id to name it, null to name none. Left out: unchanged. */
  projectId: uuid.nullable().optional(),
});

export const PATCH = withTenant(
  { permission: PERMISSIONS.CHANGELOG_POST, body: EditSchema, params: ParamsSchema },
  async ({ db, tenantUser, permissions, params, body }) => {
    if (body.body === undefined && body.projectId === undefined) {
      throw badRequest("Nothing to change.");
    }

    const { data: post } = await db
      .from("change_log_posts")
      .select("id, authorId")
      .eq("id", params.postId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!post) throw notFound("That post is not in Updates");
    if (post.authorId !== tenantUser.id) {
      throw forbidden("Only the person who wrote a post can edit it.");
    }
    if (body.body !== undefined && postLines(body.body).length === 0) {
      throw badRequest("Say what changed.");
    }
    const project = body.projectId
      ? await linkableProject(db, tenantUser, permissions, body.projectId)
      : null;

    const { data: updated, error } = await db
      .from("change_log_posts")
      .update({
        ...(body.body !== undefined
          ? { body: body.body.trim(), editedAt: new Date().toISOString() }
          : {}),
        ...(body.projectId !== undefined ? { projectId: project?.id ?? null } : {}),
      })
      .eq("id", post.id)
      .select(POST_COLUMNS)
      .single();
    if (error) throw new Error(`Could not edit the post: ${error.message}`);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "changelog.edit",
      entityType: "change_log_post",
      entityId: post.id,
      details: {
        ...(body.body !== undefined ? { words: true } : {}),
        ...(body.projectId !== undefined ? { projectId: project?.id ?? null } : {}),
      },
    });

    // The project comes back only when this request set it. What the post
    // named before is left out: the author may no longer see the board.
    const edited: Record<string, unknown> = { ...updated };
    if (body.projectId === undefined) delete edited.projectId;
    else Object.assign(edited, { projectId: project?.id ?? null, project });
    return edited;
  }
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.CHANGELOG_POST, params: ParamsSchema },
  async ({ db, tenantUser, params, permissions }) => {
    const { data: post } = await db
      .from("change_log_posts")
      .select("id, authorId")
      .eq("id", params.postId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!post) throw notFound("That post is not in Updates");

    const isAdmin = hasPermission(permissions, "*");
    if (post.authorId !== tenantUser.id && !isAdmin) {
      throw forbidden("Only the person who wrote a post, or an admin, can withdraw it.");
    }

    const { error } = await db
      .from("change_log_posts")
      .update({ deletedAt: new Date().toISOString() })
      .eq("id", post.id);
    if (error) throw new Error(`Could not withdraw the post: ${error.message}`);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "changelog.withdraw",
      entityType: "change_log_post",
      entityId: post.id,
      details: { wasAuthor: post.authorId === tenantUser.id },
    });

    return { success: true };
  }
);
