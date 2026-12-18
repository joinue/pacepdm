import type { ScopedDb } from "@/lib/tenant-db";
import { selectAll } from "@/lib/paged-query";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { recordHref } from "@/lib/record-refs";
import { canViewFolder, getFolderAccessScope, type TenantUserForAccess } from "@/lib/folder-access";
import type { SectionSwitches } from "@/lib/workspace-sections";
import { formatIssueNumber } from "@/lib/issues";
import { mustRead } from "./must-read";

/**
 * Team queues on Home: work that waits on a team, not a person
 * (docs/plans/home-page.md). One line per queue, a count and the one that has
 * waited longest, for whoever can work that queue. Each line is gated by its
 * own area's permission, never by a role's name, and shows only when the
 * queue has something in it.
 */

/** An approved ECO is listed once it has waited this long to be implemented. */
export const ECO_APPROVED_STALE_DAYS = 14;
/** Anyone's checkout is listed once it has been held this long. */
export const CHECKOUT_STALE_DAYS = 30;

export type TeamQueueKind = "issues" | "lead-times" | "ecos" | "checkouts";

export interface TeamQueueLine {
  kind: TeamQueueKind;
  count: number;
  /** The one that has waited longest. */
  oldest: { title: string; detail: string | null; since: string };
  href: string;
}

export type TeamQueueCaller = TenantUserForAccess;

function permissionsOf(caller: TeamQueueCaller): string[] {
  return Array.isArray(caller.role?.permissions) ? (caller.role.permissions as string[]) : [];
}

/** Which queues this person can work, before anything is read. */
export function workableQueues(
  caller: TeamQueueCaller,
  sections: SectionSwitches
): TeamQueueKind[] {
  const can = (p: string) => hasPermission(permissionsOf(caller), p);
  const kinds: TeamQueueKind[] = [];
  if (sections.issues && can(PERMISSIONS.ISSUE_MANAGE)) kinds.push("issues");
  if (sections.leadTimes && can(PERMISSIONS.LEAD_TIME_EDIT)) kinds.push("lead-times");
  if (can(PERMISSIONS.ECO_EDIT)) kinds.push("ecos");
  // Releasing someone else's checkout takes both (api/files/[fileId]/checkin).
  if (can(PERMISSIONS.FILE_CHECKIN) && can(PERMISSIONS.ADMIN_SETTINGS)) kinds.push("checkouts");
  return kinds;
}

function daysAgo(days: number, now: Date): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

/** New issues: the "New" tab of /issues, where someone picks them up. */
async function newIssues(db: ScopedDb): Promise<TeamQueueLine | null> {
  const { data, count } = mustRead(
    await db
      .from("issues")
      .select("id, number, title, createdAt", { count: "exact" })
      .eq("status", "OPEN")
      .is("deletedAt", null)
      .order("createdAt", { ascending: true })
      .limit(1),
    "new issues"
  );
  const oldest = (data ?? [])[0] as
    { id: string; number: number; title: string; createdAt: string } | undefined;
  if (!oldest || !count) return null;
  return {
    kind: "issues",
    count,
    // The number first: it survives a cut line on a phone.
    oldest: {
      title: `${formatIssueNumber(oldest.number)} ${oldest.title}`,
      detail: null,
      since: oldest.createdAt,
    },
    href: "/issues?tab=new",
  };
}

/** Lead times someone asked to have checked. */
async function flaggedLeadTimes(db: ScopedDb): Promise<TeamQueueLine | null> {
  const { data, count } = mustRead(
    await db
      .from("equipment_lead_times")
      .select("id, model, currentLeadTime, flaggedAt", { count: "exact" })
      .not("flaggedAt", "is", null)
      .is("deletedAt", null)
      .order("flaggedAt", { ascending: true })
      .limit(1),
    "flagged lead times"
  );
  const oldest = (data ?? [])[0] as
    { id: string; model: string; currentLeadTime: string | null; flaggedAt: string } | undefined;
  if (!oldest || !count) return null;
  return {
    kind: "lead-times",
    count,
    oldest: {
      title: oldest.model,
      detail: oldest.currentLeadTime ? `Now ${oldest.currentLeadTime}` : null,
      since: oldest.flaggedAt,
    },
    href: "/lead-times",
  };
}

/**
 * ECOs approved two weeks ago or more and still not implemented. `updatedAt`
 * stands in for when it was approved: an approved ECO is not edited.
 */
async function staleApprovedEcos(db: ScopedDb, now: Date): Promise<TeamQueueLine | null> {
  const { data, count } = mustRead(
    await db
      .from("ecos")
      .select("id, ecoNumber, title, updatedAt", { count: "exact" })
      .eq("status", "APPROVED")
      .is("deletedAt", null)
      .lte("updatedAt", daysAgo(ECO_APPROVED_STALE_DAYS, now))
      .order("updatedAt", { ascending: true })
      .limit(1),
    "approved ECOs"
  );
  const oldest = (data ?? [])[0] as
    { id: string; ecoNumber: string; title: string; updatedAt: string } | undefined;
  if (!oldest || !count) return null;
  return {
    kind: "ecos",
    count,
    oldest: { title: `${oldest.ecoNumber} ${oldest.title}`, detail: null, since: oldest.updatedAt },
    // One is opened; several go to the list.
    href: count === 1 ? `/ecos/${oldest.id}` : "/ecos",
  };
}

/**
 * Anyone's checkout held a month or more. Only files in folders this person
 * can open are counted or named: a count of files they cannot see would tell
 * them those files exist. There is no list of everyone's checkouts, so the
 * line opens the oldest file.
 */
async function staleCheckouts(
  db: ScopedDb,
  caller: TeamQueueCaller,
  now: Date
): Promise<TeamQueueLine | null> {
  type Row = {
    id: string;
    name: string;
    folderId: string;
    checkedOutAt: string;
    checkedOutBy: { fullName: string | null } | { fullName: string | null }[] | null;
  };
  const rows = await selectAll<Row>((from, to) =>
    db
      .from("files")
      .select(
        "id, name, folderId, checkedOutAt, checkedOutBy:tenant_users!files_checkedOutById_fkey(fullName)"
      )
      .eq("isCheckedOut", true)
      .is("deletedAt", null)
      .lte("checkedOutAt", daysAgo(CHECKOUT_STALE_DAYS, now))
      .order("checkedOutAt", { ascending: true })
      .order("id")
      .range(from, to)
  );
  if (rows.length === 0) return null;
  const scope = await getFolderAccessScope(caller);
  const visible = rows.filter((f) => canViewFolder(scope, f.folderId));
  const oldest = visible[0];
  if (!oldest) return null;
  const holder = Array.isArray(oldest.checkedOutBy)
    ? oldest.checkedOutBy[0]?.fullName
    : oldest.checkedOutBy?.fullName;
  return {
    kind: "checkouts",
    count: visible.length,
    oldest: {
      title: oldest.name,
      detail: holder ? `Held by ${holder}` : null,
      since: oldest.checkedOutAt,
    },
    href: recordHref("file", oldest.id),
  };
}

/** The queues this person can work that have something in them, in a fixed order. */
export async function loadTeamQueues(
  db: ScopedDb,
  caller: TeamQueueCaller,
  sections: SectionSwitches,
  now = new Date()
): Promise<TeamQueueLine[]> {
  const kinds = workableQueues(caller, sections);
  const read: Record<TeamQueueKind, () => Promise<TeamQueueLine | null>> = {
    issues: () => newIssues(db),
    "lead-times": () => flaggedLeadTimes(db),
    ecos: () => staleApprovedEcos(db, now),
    checkouts: () => staleCheckouts(db, caller, now),
  };
  const lines = await Promise.all(kinds.map((kind) => read[kind]()));
  return lines.filter((line): line is TeamQueueLine => line !== null);
}
