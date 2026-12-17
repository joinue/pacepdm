import type { ScopedDb } from "@/lib/tenant-db";
import type { SectionSwitches } from "@/lib/workspace-sections";
import { categoryLabel, UPDATES_PATH } from "@/lib/change-log";
import { mustRead } from "./must-read";

/**
 * "What's new" on Home: Updates posts you have not read, and recent releases.
 *
 * Anyone with a session can read both, so this is the section that keeps a
 * person with no other involvement from landing on an empty page
 * (docs/plans/home-page.md). A release is named by its name and ECO number
 * only, never by the files in its manifest, which may sit in folders the
 * reader cannot open.
 */

export const WHATS_NEW_DAYS = 30;
export const WHATS_NEW_LIMIT = 5;
/** Unread is worked out from this many recent posts; enough for a month of a busy feed. */
const POSTS_CHECKED = 50;
/** How much of a post's body stands in for its title. */
const POST_TITLE_CHARS = 120;

export interface WhatsNewPost {
  id: string;
  title: string;
  category: string;
  author: string | null;
  createdAt: string;
  href: string;
}

export interface WhatsNewRelease {
  id: string;
  name: string;
  ecoNumber: string | null;
  releasedAt: string;
  href: string;
}

export interface WhatsNew {
  posts: WhatsNewPost[];
  /** Unread posts beyond the ones shown. */
  morePosts: number;
  releases: WhatsNewRelease[];
}

/** A post's first line, cut to a title's length. */
export function postTitle(body: string): string {
  const line = body.trim().split(/\r?\n/, 1)[0]?.trim() ?? "";
  return line.length > POST_TITLE_CHARS ? `${line.slice(0, POST_TITLE_CHARS - 1)}…` : line;
}

export async function loadWhatsNew(
  db: ScopedDb,
  callerId: string,
  sections: SectionSwitches,
  now = new Date()
): Promise<WhatsNew> {
  const since = new Date(now.getTime() - WHATS_NEW_DAYS * 86_400_000).toISOString();

  type PostRow = {
    id: string;
    body: string;
    category: string;
    createdAt: string;
    author: { fullName: string } | null;
  };
  type ReleaseRow = { id: string; name: string; ecoNumber: string | null; releasedAt: string };
  type Result = { data: unknown; error: { message: string } | null };

  const [posts, releases]: [PostRow[], ReleaseRow[]] = await Promise.all([
    sections.changeLog
      ? db
          .from("change_log_posts")
          .select(
            "id, body, category, createdAt, author:tenant_users!change_log_posts_authorId_fkey(fullName)"
          )
          .is("deletedAt", null)
          // Not your own. A post whose author has left keeps a null author,
          // and `neq` alone would drop it.
          .or(`authorId.is.null,authorId.neq.${callerId}`)
          .gte("createdAt", since)
          .order("createdAt", { ascending: false })
          .limit(POSTS_CHECKED)
          .then((r: Result) => (mustRead(r, "recent updates").data ?? []) as PostRow[])
      : Promise.resolve<PostRow[]>([]),
    db
      .from("releases")
      .select("id, name, ecoNumber, releasedAt")
      .gte("releasedAt", since)
      .order("releasedAt", { ascending: false })
      .limit(WHATS_NEW_LIMIT)
      .then((r: Result) => (mustRead(r, "recent releases").data ?? []) as ReleaseRow[]),
  ]);

  let unread = posts;
  if (posts.length > 0) {
    const { data: reads } = mustRead(
      await db
        .from("change_log_reads")
        .select("postId")
        .eq("userId", callerId)
        .in(
          "postId",
          posts.map((p) => p.id)
        )
        .limit(POSTS_CHECKED),
      "which updates you have read"
    );
    const read = new Set(((reads ?? []) as { postId: string }[]).map((r) => r.postId));
    unread = posts.filter((p) => !read.has(p.id));
  }

  return {
    posts: unread.slice(0, WHATS_NEW_LIMIT).map((p) => ({
      id: p.id,
      title: postTitle(p.body) || categoryLabel(p.category),
      category: categoryLabel(p.category),
      author: p.author?.fullName ?? null,
      createdAt: p.createdAt,
      href: `${UPDATES_PATH}?post=${p.id}`,
    })),
    morePosts: Math.max(0, unread.length - WHATS_NEW_LIMIT),
    releases: releases.map((r) => ({ ...r, href: `/releases/${r.id}` })),
  };
}
