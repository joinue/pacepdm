import { withTenant } from "@/lib/api-route";
import { isMissingFunctionError } from "@/lib/folder-access";
import { log } from "@/lib/log";
import {
  categoryOfLink,
  isNotificationType,
  zeroByCategory,
  zeroByType,
} from "@/lib/notification-types";
import { selectAll } from "@/lib/paged-query";
import type { ScopedDb } from "@/lib/tenant-db";

// Unread-notification counts sliced two ways: by `type` (used to colour
// tabs on the /notifications page) and by "category" — a coarser
// grouping that maps onto sidebar nav items. Categories overlap with
// types but aren't identical: a BOM status change uses type=transition
// with link=/boms/... , and a file release uses type=transition with
// link=/vault?fileId=... — we need to split them for the sidebar.
//
// We return one object so the client makes a single request instead of
// fanning out.
//
// The database counts (migration 073, `notification_unread_counts`): one row
// per type and link section, so the response no longer depends on how many
// rows PostgREST will return. It used to fetch every unread row and count
// them here, which stopped at 1,000 with no error.
//
// Both bucket lists come from notification-types.ts. They were spelled out
// here, so a type added there was counted toward `total` and nothing else.

/** A count of unread notifications sharing a type and a link section. */
type Group = { type: unknown; link: string | null; count: number };

export const GET = withTenant({}, async ({ db, tenantUser }) => {
  const byType = zeroByType();
  const byCategory = zeroByCategory();
  let total = 0;

  for (const group of await unreadGroups(db, tenantUser.id)) {
    total += group.count;
    if (isNotificationType(group.type)) byType[group.type] += group.count;
    const category = categoryOfLink(group.link);
    if (category) byCategory[category] += group.count;
  }

  return { total, byType, byCategory };
});

async function unreadGroups(db: ScopedDb, userId: string): Promise<Group[]> {
  try {
    const rows = await selectAll<{ type: string; section: string | null; count: number }>(
      (from, to) =>
        db
          .rpc("notification_unread_counts", { p_tenant_id: db.tenantId, p_user_id: userId })
          .order("type")
          .order("section")
          .range(from, to)
    );
    // `section` is the link's first path segment ("/boms"), which
    // `categoryOfLink` maps exactly as it maps the whole link.
    return rows.map((r) => ({ type: r.type, link: r.section, count: Number(r.count) }));
  } catch (err) {
    if (!isMissingFunctionError(err)) throw err;
    log.warn("notification_unread_counts RPC missing — counting rows. Apply migration 073.", {
      tenantId: db.tenantId,
      userId,
    });
  }

  // Until migration 073 is pasted: every unread row, paged past the row cap.
  const rows = await selectAll<{ type: unknown; link: string | null }>((from, to) =>
    db
      .from("notifications")
      .select("id, type, link")
      .eq("userId", userId)
      .eq("isRead", false)
      .order("id")
      .range(from, to)
  );
  return rows.map((r) => ({ type: r.type, link: r.link, count: 1 }));
}
