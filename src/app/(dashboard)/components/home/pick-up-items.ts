import type { ScopedDb } from "@/lib/tenant-db";
import { recordsForActivity } from "@/lib/audit-log";
import { canViewFolder, getFolderAccessScope, type TenantUserForAccess } from "@/lib/folder-access";
import { daysBetween, todayIn } from "@/lib/timezone";
import { mustRead } from "./must-read";

/**
 * "Pick up where you left off" on Home (docs/plans/home-page.md): the last
 * files, parts, BOMs and ECOs you changed, newest first, one row per record.
 *
 * Read from your own audit rows. A record is named through
 * `recordsForActivity`, so a file in a folder you can no longer open is left
 * out, and so is anything deleted since: there is nowhere to pick it up.
 */

export const PICK_UP_DAYS = 30;
export const PICK_UP_LIMIT = 6;
/** The kinds of record you work on and come back to. */
export const PICK_UP_TYPES = ["file", "part", "bom", "eco"] as const;
export type PickUpType = (typeof PICK_UP_TYPES)[number];
/**
 * Your audit rows read to find them. A morning of check-ins on one file is
 * many rows for one record, so this reads well past PICK_UP_LIMIT.
 */
const ROWS_READ = 200;
/** Records named at most: enough spare for a few deleted or out of sight. */
const CANDIDATES = PICK_UP_LIMIT * 3;

export interface PickUpItem {
  key: string;
  type: PickUpType;
  label: string;
  href: string;
  /** Your last action on it, as an audit action ("file.checkin"). */
  action: string;
  at: string;
}

type Row = { id: string; action: string; entityType: string; entityId: string; createdAt: string };

export async function loadPickUp(
  db: ScopedDb,
  caller: TenantUserForAccess,
  now = new Date()
): Promise<PickUpItem[]> {
  const since = new Date(now.getTime() - PICK_UP_DAYS * 86_400_000).toISOString();
  const { data } = mustRead(
    await db
      .from("audit_logs")
      .select("id, action, entityType, entityId, createdAt")
      .eq("userId", caller.id)
      .in("entityType", [...PICK_UP_TYPES])
      .gte("createdAt", since)
      .order("createdAt", { ascending: false })
      .limit(ROWS_READ),
    "what you worked on"
  );

  // Your latest row per record.
  const seen = new Set<string>();
  const latest: Row[] = [];
  for (const row of (data ?? []) as Row[]) {
    const key = `${row.entityType}:${row.entityId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    latest.push(row);
    if (latest.length === CANDIDATES) break;
  }
  if (latest.length === 0) return [];

  const scope = latest.some((row) => row.entityType === "file")
    ? await getFolderAccessScope(caller)
    : null;
  const records = await recordsForActivity(
    db,
    latest,
    (folderId) => !!scope && canViewFolder(scope, folderId)
  );

  const items: PickUpItem[] = [];
  for (const row of latest) {
    const record = records.get(row.id);
    if (!record?.href) continue;
    items.push({
      key: `${row.entityType}:${row.entityId}`,
      type: row.entityType as PickUpType,
      label: record.label,
      href: record.href,
      action: row.action,
      at: row.createdAt,
    });
    if (items.length === PICK_UP_LIMIT) break;
  }
  return items;
}

/**
 * When, short enough to leave a file name its room on a phone. "Today" and
 * "Yesterday" are calendar days on the reader's clock, not 24-hour spans:
 * yesterday afternoon is "Yesterday" at nine this morning.
 */
export function agoLabel(at: string, zone: string, now: Date): string {
  const days = Math.max(0, daysBetween(todayIn(zone, new Date(at)), todayIn(zone, now)));
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return `${days} days ago`;
}
