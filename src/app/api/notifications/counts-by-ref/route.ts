import { withTenant } from "@/lib/api-route";
import { isMissingFunctionError } from "@/lib/folder-access";
import { log } from "@/lib/log";
import { selectAll } from "@/lib/paged-query";
import type { ScopedDb } from "@/lib/tenant-db";
import { z } from "@/lib/validation";

/**
 * Per-refId unread count for the current user, optionally filtered by
 * link prefix. Used by list pages (BOMs, ECOs, etc.) to show a badge on
 * the individual row that has new activity, instead of only the
 * category-level badge in the sidebar.
 *
 * Example: GET /api/notifications/counts-by-ref?prefix=/boms/
 * Returns: { counts: { "<bomId>": 2, "<bomId2>": 1 } }
 *
 * The database counts (migration 073, `notification_unread_counts_by_ref`):
 * one row per record, paged, so the badges no longer depend on how many
 * notification rows PostgREST will return. The prefix is matched literally;
 * the old `LIKE` read `_` and `%` in it as wildcards.
 */

const QuerySchema = z.object({ prefix: z.string().optional() });

export const GET = withTenant({ query: QuerySchema }, async ({ db, tenantUser, query }) => {
  const counts: Record<string, number> = {};
  for (const { refId, count } of await unreadByRef(db, tenantUser.id, query.prefix ?? null)) {
    counts[refId] = (counts[refId] || 0) + count;
  }
  return { counts };
});

async function unreadByRef(
  db: ScopedDb,
  userId: string,
  prefix: string | null
): Promise<Array<{ refId: string; count: number }>> {
  try {
    const rows = await selectAll<{ refId: string; count: number }>((from, to) =>
      db
        .rpc("notification_unread_counts_by_ref", {
          p_tenant_id: db.tenantId,
          p_user_id: userId,
          p_link_prefix: prefix,
        })
        .order("refId")
        .range(from, to)
    );
    return rows.map((r) => ({ refId: r.refId, count: Number(r.count) }));
  } catch (err) {
    if (!isMissingFunctionError(err)) throw err;
    log.warn(
      "notification_unread_counts_by_ref RPC missing — counting rows. Apply migration 073.",
      { tenantId: db.tenantId, userId }
    );
  }

  // Until migration 073 is pasted: every unread row with a refId, paged.
  // The prefix is escaped so it matches literally, as the function does.
  const rows = await selectAll<{ refId: string | null }>((from, to) => {
    let q = db
      .from("notifications")
      .select("id, refId")
      .eq("userId", userId)
      .eq("isRead", false)
      .not("refId", "is", null);
    if (prefix !== null) q = q.like("link", `${prefix.replace(/[\\%_]/g, "\\$&")}%`);
    return q.order("id").range(from, to);
  });
  return rows
    .filter((r): r is { refId: string } => !!r.refId)
    .map((r) => ({ refId: r.refId, count: 1 }));
}
