import type { ScopedDb } from "@/lib/tenant-db";
import type { SectionSwitches } from "@/lib/workspace-sections";
import { formatIssueNumber } from "@/lib/issues";
import { mustRead } from "./must-read";

/**
 * "Your reports and requests" on Home (docs/plans/home-page.md): what came
 * back on things this person asked of others.
 *
 *   - An issue they reported that has news they have not read: a reply, a
 *     new owner, a close. The reporter is already notified of each, and
 *     opening the issue reads those notifications (issue-view.tsx), so an
 *     unread one is exactly "changed since you last opened it". No new
 *     last-seen record was needed.
 *   - A lead time they asked to have checked: still waiting, or answered in
 *     the last week. A flag is cleared when it is answered, so the answer is
 *     found in the audit log, after their own `leadtime.flag` row.
 */

/** The section shows this many rows; the rest are counted. */
export const YOUR_REPORTS_LIMIT = 8;
/** An answered lead-time check stays on Home this long after it is answered. */
export const ANSWERED_SHOWN_DAYS = 7;
/** Flags older than this are not looked for answers. */
const FLAG_LOOKBACK_DAYS = 30;
/** Enough unread issue notifications to find the issues behind them. */
const NOTIFICATION_READ_LIMIT = 50;

export type ReportState = "news" | "waiting" | "answered";

export interface ReportItem {
  key: string;
  kind: "issue" | "lead-time";
  state: ReportState;
  title: string;
  detail: string | null;
  href: string;
  /** When the news came, the check was asked for, or the answer came (ISO). */
  since: string;
}

export interface ReportList {
  items: ReportItem[];
  more: number;
  /** Where the ones not shown are listed. */
  moreHref: string;
}

function daysAgo(days: number, now: Date): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

/** Issues you reported with notifications about them you have not read. Newest news first. */
async function issuesWithNews(db: ScopedDb, callerId: string): Promise<ReportItem[]> {
  const { data: unread } = mustRead(
    await db
      .from("notifications")
      .select("refId, title, createdAt")
      .eq("userId", callerId)
      .eq("type", "issue")
      .eq("isRead", false)
      .not("refId", "is", null)
      .order("createdAt", { ascending: false })
      .limit(NOTIFICATION_READ_LIMIT),
    "your issue notifications"
  );
  // The newest unread notice per issue says what happened.
  const latest = new Map<string, { title: string; createdAt: string }>();
  for (const n of (unread ?? []) as { refId: string; title: string; createdAt: string }[]) {
    if (!latest.has(n.refId)) latest.set(n.refId, n);
  }
  if (latest.size === 0) return [];

  const { data: issues } = mustRead(
    await db
      .from("issues")
      .select("id, number, title")
      .in("id", [...latest.keys()])
      .eq("reporterId", callerId)
      .is("deletedAt", null)
      .limit(NOTIFICATION_READ_LIMIT),
    "the issues you reported"
  );
  return ((issues ?? []) as { id: string; number: number; title: string }[])
    .map((issue): ReportItem => {
      const news = latest.get(issue.id)!;
      return {
        key: `issue:${issue.id}`,
        kind: "issue",
        state: "news",
        title: `${formatIssueNumber(issue.number)} ${issue.title}`,
        detail: news.title,
        href: `/issues/${issue.id}`,
        since: news.createdAt,
      };
    })
    .sort((a, b) => b.since.localeCompare(a.since));
}

/**
 * Whether an audit row cleared a lead-time flag. Setting the quoted lead time
 * clears it (`answeredCheck`, stamped since Home asked); rows from before
 * that count when the number changed.
 */
function endsCheck(a: {
  action: string;
  details: { from?: unknown; to?: unknown; answeredCheck?: unknown } | null;
}) {
  if (a.action === "leadtime.flag_cleared") return true;
  return a.details?.answeredCheck === true || a.details?.from !== a.details?.to;
}

type LeadTimeRow = { id: string; model: string; currentLeadTime: string | null };

/** Lead-time checks you asked for: those still waiting, then those answered lately. */
async function leadTimeChecks(db: ScopedDb, callerId: string, now: Date): Promise<ReportItem[]> {
  const [waitingRead, flagsRead] = await Promise.all([
    db
      .from("equipment_lead_times")
      .select("id, model, currentLeadTime, flaggedAt")
      .eq("flaggedById", callerId)
      .not("flaggedAt", "is", null)
      .is("deletedAt", null)
      .order("flaggedAt", { ascending: true })
      .limit(YOUR_REPORTS_LIMIT),
    db
      .from("audit_logs")
      .select("entityId, createdAt")
      .eq("userId", callerId)
      .eq("action", "leadtime.flag")
      .gte("createdAt", daysAgo(FLAG_LOOKBACK_DAYS, now))
      .order("createdAt", { ascending: false })
      .limit(NOTIFICATION_READ_LIMIT),
  ]);
  const waitingRows = (mustRead(waitingRead, "your lead-time checks").data ??
    []) as (LeadTimeRow & {
    flaggedAt: string;
  })[];
  const waiting = waitingRows.map((row): ReportItem => ({
    key: `lead-time:${row.id}`,
    kind: "lead-time",
    state: "waiting",
    title: row.model,
    detail: `You asked for a check · now ${row.currentLeadTime ?? "not set"}`,
    href: "/lead-times",
    since: row.flaggedAt,
  }));

  // Your latest flag on each lead time that is no longer waiting on you.
  const stillWaiting = new Set(waitingRows.map((row) => row.id));
  const flaggedAt = new Map<string, string>();
  for (const f of (mustRead(flagsRead, "your lead-time checks").data ?? []) as {
    entityId: string;
    createdAt: string;
  }[]) {
    if (!stillWaiting.has(f.entityId) && !flaggedAt.has(f.entityId)) {
      flaggedAt.set(f.entityId, f.createdAt);
    }
  }
  if (flaggedAt.size === 0) return waiting;

  const ids = [...flaggedAt.keys()];
  const [answersRead, rowsRead] = await Promise.all([
    db
      .from("audit_logs")
      .select(
        "entityId, action, details, createdAt, userId, user:tenant_users!audit_logs_userId_fkey(fullName)"
      )
      .eq("entityType", "equipment_lead_time")
      .in("entityId", ids)
      .in("action", ["leadtime.update", "leadtime.flag_cleared"])
      .gte("createdAt", daysAgo(ANSWERED_SHOWN_DAYS, now))
      .order("createdAt", { ascending: true })
      .limit(200),
    db
      .from("equipment_lead_times")
      .select("id, model, currentLeadTime")
      .in("id", ids)
      .is("deletedAt", null)
      .limit(NOTIFICATION_READ_LIMIT),
  ]);
  type Answer = {
    entityId: string;
    action: string;
    details: { from?: unknown; to?: unknown; answeredCheck?: unknown } | null;
    createdAt: string;
    userId: string | null;
    user: { fullName: string | null } | { fullName: string | null }[] | null;
  };
  // What ended the check: the first event after your flag that cleared it.
  // An edit to a note leaves the flag up, so it is not an answer; withdrawing
  // the check yourself is not one either.
  const ended = new Map<string, Answer>();
  for (const a of (mustRead(answersRead, "answers to your lead-time checks").data ??
    []) as Answer[]) {
    const asked = flaggedAt.get(a.entityId);
    if (!asked || a.createdAt < asked || ended.has(a.entityId)) continue;
    if (endsCheck(a)) ended.set(a.entityId, a);
  }
  const answered = new Map([...ended].filter(([, a]) => a.userId !== callerId));
  const rows = new Map(
    ((mustRead(rowsRead, "the lead times you asked about").data ?? []) as LeadTimeRow[]).map(
      (row) => [row.id, row]
    )
  );
  const answers = [...answered.values()]
    .filter((a) => rows.has(a.entityId))
    .map((a): ReportItem => {
      const row = rows.get(a.entityId)!;
      const by = Array.isArray(a.user) ? a.user[0]?.fullName : a.user?.fullName;
      return {
        key: `lead-time:${row.id}`,
        kind: "lead-time",
        state: "answered",
        title: row.model,
        detail: [`Answered: ${row.currentLeadTime ?? "not set"}`, by].filter(Boolean).join(" · "),
        href: "/lead-times",
        since: a.createdAt,
      };
    })
    .sort((a, b) => b.since.localeCompare(a.since));
  return [...answers, ...waiting];
}

/**
 * News first (it is what changed), then answers, then what still waits. Only
 * the areas the workspace has on are read.
 */
export async function loadYourReports(
  db: ScopedDb,
  callerId: string,
  sections: SectionSwitches,
  now = new Date()
): Promise<ReportList> {
  const [issues, leadTimes] = await Promise.all([
    sections.issues ? issuesWithNews(db, callerId) : Promise.resolve([]),
    sections.leadTimes ? leadTimeChecks(db, callerId, now) : Promise.resolve([]),
  ]);
  const all = [...issues, ...leadTimes];
  const rest = all.slice(YOUR_REPORTS_LIMIT);
  return {
    items: all.slice(0, YOUR_REPORTS_LIMIT),
    more: rest.length,
    moreHref: rest.some((item) => item.kind === "issue") ? "/issues?tab=reported" : "/lead-times",
  };
}
