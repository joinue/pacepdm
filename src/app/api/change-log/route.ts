import { v4 as newId } from "uuid";
import { withTenant, badRequest, forbidden, notFound } from "@/lib/api-route";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { notify, sideEffect } from "@/lib/notifications";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { linkableProject, projectRefs, type ProjectRef } from "@/lib/project-store";
import {
  COMMENT_COLUMNS,
  DEFAULT_CATEGORY,
  POST_COLUMNS,
  POST_MAX_LENGTH,
  UPDATES_PATH,
  categoryLabel,
  isChangeLogCategory,
  postLines,
} from "@/lib/change-log";
import {
  checkedRecordIds,
  loadRecordLookup,
  recordRefsOf,
  type RecordIds,
} from "@/lib/record-refs-server";
import { z, nonEmptyString, optionalString, uuid } from "@/lib/validation";

/**
 * The change log — what engineering changed, for the people who have to
 * answer customers about it.
 *
 * Reading needs nothing beyond a session: sales holds a read-only role, and a
 * feed sales cannot open is the email thread it replaces. Posting needs
 * CHANGELOG_POST.
 *
 * A post is a notice. It carries no status, gates nothing, and nothing waits
 * on it — the moment it can hold something up it is a second ECO.
 *
 * A post may name the part, file, ECO or release it is about. Each id is
 * checked against this workspace before it is stored, a file against the
 * author's folder access too; and a file's name is sent back only to a reader
 * who can open its folder (lib/record-refs-server.ts).
 *
 * A post may name the project it is about. The post itself stays open to
 * everyone; the project's name is sent only to a reader who holds
 * `project.view`, which is the boundary the board keeps.
 */

const PAGE_SIZE = 50;

/** `?project=<id>` narrows the feed to what was said about one project. */
const FeedQuerySchema = z.object({ project: uuid.optional() });

const NewPostSchema = z.object({
  body: nonEmptyString.max(POST_MAX_LENGTH, `Keep it under ${POST_MAX_LENGTH} characters`),
  category: optionalString,
  /** What the post is about, when it is about a record. All optional. */
  partId: optionalString,
  fileId: optionalString,
  ecoId: optionalString,
  releaseId: optionalString,
  projectId: uuid.nullable().optional(),
});

type PostRow = Record<string, unknown> & { id: string; projectId?: string | null };

export const GET = withTenant(
  { query: FeedQuerySchema },
  async ({ db, tenantUser, permissions, query }) => {
    const seesProjects = hasPermission(permissions, PERMISSIONS.PROJECT_VIEW);
    if (query.project && !seesProjects) {
      throw forbidden("Seeing a project's updates needs access to the project board.");
    }

    const newest = db.from("change_log_posts").select(POST_COLUMNS).is("deletedAt", null);
    const { data, error } = await (query.project ? newest.eq("projectId", query.project) : newest)
      .order("createdAt", { ascending: false })
      .limit(PAGE_SIZE);
    if (error) throw new Error(`Could not load the change log: ${error.message}`);
    const posts = (data ?? []) as unknown as PostRow[];

    const projects = seesProjects
      ? await projectRefs(db, tenantUser, [query.project, ...posts.map((post) => post.projectId)])
      : new Map<string, ProjectRef>();
    const about = query.project ? (projects.get(query.project) ?? null) : null;
    if (query.project && !about) throw notFound("That project does not exist");

    const ids = posts.map((post) => post.id);
    if (ids.length === 0) return { posts: [], project: about };

    // The records the posts name, by name, for this reader.
    const records = await loadRecordLookup(db, tenantUser, posts as RecordIds[]);

    // Attachments, read receipts and replies for the page of posts being
    // shown. The whole thread comes with the post: replies are short and few,
    // and the feed decides how many of them to show at once.
    // lint-conventions-allow: child-table-direct-query — keyed by the ids of
    // posts just read through the scoped client.
    const [attachments, reads, comments] = await Promise.all([
      selectAllIn<{ id: string; postId: string; fileName: string; sizeBytes: number | null }>(
        ids,
        (chunk, from, to) =>
          db
            .from("change_log_files")
            .select("id, postId, fileName, sizeBytes")
            .in("postId", chunk)
            .order("createdAt")
            .range(from, to)
      ),
      selectAllIn<{ postId: string; userId: string; reader: unknown }>(ids, (chunk, from, to) =>
        db
          .from("change_log_reads")
          .select("postId, userId, reader:tenant_users!change_log_reads_userId_fkey(fullName)")
          .in("postId", chunk)
          .order("postId")
          .range(from, to)
      ),
      selectAllIn<{ id: string; postId: string; createdAt: string }>(ids, (chunk, from, to) =>
        db
          .from("change_log_comments")
          .select(COMMENT_COLUMNS)
          .in("postId", chunk)
          .is("deletedAt", null)
          .order("createdAt")
          .range(from, to)
      ),
    ]);

    const filesByPost = new Map<string, typeof attachments>();
    for (const file of attachments) {
      filesByPost.set(file.postId, [...(filesByPost.get(file.postId) ?? []), file]);
    }
    const readsByPost = new Map<string, typeof reads>();
    for (const read of reads) {
      readsByPost.set(read.postId, [...(readsByPost.get(read.postId) ?? []), read]);
    }
    // Oldest first within a thread, whatever order the pages came back in.
    const commentsByPost = new Map<string, typeof comments>();
    for (const comment of comments) {
      commentsByPost.set(comment.postId, [...(commentsByPost.get(comment.postId) ?? []), comment]);
    }
    for (const thread of commentsByPost.values()) {
      thread.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }

    return {
      posts: posts.map((post) => {
        const seen = readsByPost.get(post.id) ?? [];
        // Null for a reader who cannot see the board, whatever the post names.
        const project = (post.projectId && projects.get(post.projectId)) || null;
        return {
          ...post,
          projectId: project?.id ?? null,
          project,
          about: recordRefsOf(post as RecordIds, records),
          attachments: filesByPost.get(post.id) ?? [],
          comments: commentsByPost.get(post.id) ?? [],
          readBy: seen.map((r) => ({ userId: r.userId, reader: r.reader })),
          readByMe: seen.some((r) => r.userId === tenantUser.id),
        };
      }),
      project: about,
    };
  }
);

export const POST = withTenant(
  { permission: PERMISSIONS.CHANGELOG_POST, body: NewPostSchema },
  async ({ db, tenantUser, permissions, body }) => {
    const category = body.category?.trim() || DEFAULT_CATEGORY;
    if (!isChangeLogCategory(category)) {
      throw badRequest(`"${category}" is not one of the change-log categories.`);
    }
    if (postLines(body.body).length === 0) {
      throw badRequest("Say what changed.");
    }
    const project = body.projectId
      ? await linkableProject(db, tenantUser, permissions, body.projectId)
      : null;
    // These used to be stored exactly as sent. The columns reference every
    // workspace's rows, so that took another tenant's id without a word.
    const named = await checkedRecordIds(db, tenantUser, {
      partId: body.partId ?? null,
      fileId: body.fileId ?? null,
      ecoId: body.ecoId ?? null,
      releaseId: body.releaseId ?? null,
    });

    const { data: post, error } = await db
      .from("change_log_posts")
      .insert({
        id: newId(),
        body: body.body.trim(),
        category,
        authorId: tenantUser.id,
        ...named,
        projectId: project?.id ?? null,
        createdAt: new Date().toISOString(),
      })
      .select(POST_COLUMNS)
      .single();
    if (error) throw new Error(`Could not post: ${error.message}`);

    // Everyone active hears about it. A post nobody is told about is a wall
    // people are expected to remember to visit, which is what this replaces.
    const people = await selectAll<{ id: string }>((from, to) =>
      db.from("tenant_users").select("id").eq("isActive", true).order("id").range(from, to)
    );

    // The project is left out of the notification on purpose: it goes to
    // everyone, and not everyone can see the board.
    const firstLine = postLines(body.body)[0] ?? "";
    await sideEffect(
      notify({
        tenantId: tenantUser.tenantId,
        userIds: people.map((person) => person.id),
        title: `${categoryLabel(category)}: ${firstLine.slice(0, 80)}`,
        message: `${tenantUser.fullName ?? "Someone"} posted an update.`,
        type: "changelog",
        link: UPDATES_PATH,
        refId: post.id,
        actorId: tenantUser.id,
      }),
      "notify change log post"
    );

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "changelog.post",
      entityType: "change_log_post",
      entityId: post.id,
      details: { category, told: people.length, ...(project ? { projectId: project.id } : {}) },
    });

    return {
      ...post,
      projectId: project?.id ?? null,
      project,
      about: recordRefsOf(named, await loadRecordLookup(db, tenantUser, [named])),
      attachments: [],
      comments: [],
      readBy: [],
      readByMe: false,
    };
  }
);
