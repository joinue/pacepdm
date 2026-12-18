import type { ScopedDb } from "@/lib/tenant-db";
import { selectAllIn } from "@/lib/paged-query";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { loadApprovalSubjects, withSubject, type SubjectRef } from "@/lib/approval-subject";
import { canViewFolder, getFolderAccessScope, type TenantUserForAccess } from "@/lib/folder-access";
import { ISSUE_CLOSED_STATUSES } from "@/lib/status-flows";
import { ecosAwaitingDirectDecision } from "@/lib/eco-sign-off";
import { mustRead } from "./must-read";
import { addDays } from "@/lib/timezone";
import type { SectionSwitches } from "@/lib/workspace-sections";

/**
 * What is waiting on this person: the "Needs you" list on Home.
 *
 * An item is here only if it is theirs AND they can act on it
 * (docs/plans/home-page.md). Shared queues (unowned issues, flagged lead
 * times) wait on a team, not a person, and are not listed here. No item is
 * here because of a role's name: involvement puts it in, the permission to
 * act and the workspace's switched-off areas keep it out.
 */

/** Checkouts held this long are listed: they block teammates. */
export const STALE_CHECKOUT_DAYS = 7;
/** A project you lead is listed when its target date is this close, or past. */
export const PROJECT_DUE_DAYS = 14;
/** The list shows this many rows; the rest are counted per kind. */
export const NEEDS_YOU_LIMIT = 12;
/** Each kind's own read stops here. Enough to fill the list and count past it. */
const KIND_FETCH_LIMIT = NEEDS_YOU_LIMIT;

export type NeedsYouKind =
  | "approval"
  | "project-overdue"
  | "eco-rejected"
  | "issue"
  | "project-due"
  | "eco-approved"
  | "checkout";

/** Most urgent first. Someone else waiting on you outranks your own loose ends. */
export const KIND_ORDER: NeedsYouKind[] = [
  "approval",
  "project-overdue",
  "eco-rejected",
  "issue",
  "project-due",
  "eco-approved",
  "checkout",
];

/** Where "and N more" of a kind goes: the list that holds all of them. */
export const KIND_LIST: Record<NeedsYouKind, { label: string; href: string }> = {
  approval: { label: "approvals", href: "/approvals" },
  "project-overdue": { label: "overdue projects", href: "/projects" },
  "eco-rejected": { label: "ECOs sent back", href: "/ecos" },
  issue: { label: "issues", href: "/issues" },
  "project-due": { label: "projects due", href: "/projects" },
  "eco-approved": { label: "approved ECOs", href: "/ecos" },
  checkout: { label: "stale checkouts", href: "/vault?view=checkouts" },
};

export interface NeedsYouItem {
  kind: NeedsYouKind;
  /** Unique across kinds. */
  key: string;
  title: string;
  /** A short second line: what it is, where it is. */
  detail: string | null;
  href: string;
  /**
   * When it started waiting (ISO). For a project this is its target date, and
   * a sooner date sorts first either way.
   */
  since: string;
}

export interface NeedsYouList {
  items: NeedsYouItem[];
  /** Per kind, how many exist beyond the rows shown. */
  more: Partial<Record<NeedsYouKind, number>>;
}

/** Most urgent kind first, oldest first within a kind; then cap, counting what was cut. */
export function arrangeNeedsYou(
  items: NeedsYouItem[],
  totals: Partial<Record<NeedsYouKind, number>> = {},
  limit = NEEDS_YOU_LIMIT
): NeedsYouList {
  const rank = (k: NeedsYouKind) => KIND_ORDER.indexOf(k);
  const sorted = [...items].sort(
    (a, b) => rank(a.kind) - rank(b.kind) || a.since.localeCompare(b.since)
  );
  const shown = sorted.slice(0, limit);
  const more: Partial<Record<NeedsYouKind, number>> = {};
  for (const kind of KIND_ORDER) {
    const fetched = items.filter((i) => i.kind === kind).length;
    const total = Math.max(totals[kind] ?? fetched, fetched);
    const visible = shown.filter((i) => i.kind === kind).length;
    if (total > visible) more[kind] = total - visible;
  }
  return { items: shown, more };
}

export type NeedsYouCaller = TenantUserForAccess;

type Loaded = { items: NeedsYouItem[]; totals: Partial<Record<NeedsYouKind, number>> };
const none: Loaded = { items: [], totals: {} };

function daysFromNow(days: number, now: Date): string {
  return new Date(now.getTime() + days * 86_400_000).toISOString();
}

/** Decisions pending for a group you are in, on a request still open. As /api/approvals. */
async function approvals(db: ScopedDb, caller: NeedsYouCaller): Promise<Loaded> {
  const { data: memberships } = mustRead(
    await db.from("approval_group_members").select("groupId").eq("userId", caller.id),
    "your approval groups"
  );
  const groupIds = ((memberships ?? []) as { groupId: string }[]).map((m) => m.groupId);
  if (groupIds.length === 0) return none;

  type Row = {
    id: string;
    createdAt: string;
    request: (SubjectRef & { id: string; title: string; status: string }) | null;
  };
  const rows = await selectAllIn<Row>(groupIds, (chunk, from, to) =>
    db
      .from("approval_decisions")
      .select(
        "id, createdAt, request:approval_requests!approval_decisions_requestId_fkey(id, entityType, entityId, title, status)"
      )
      .in("groupId", chunk)
      .eq("status", "PENDING")
      .order("createdAt", { ascending: true })
      .order("id")
      .range(from, to)
  );

  // One row per request: someone in two of its groups decides it once.
  const byRequest = new Map<string, Row & { request: NonNullable<Row["request"]> }>();
  for (const row of rows) {
    if (row.request?.status !== "PENDING") continue;
    if (!byRequest.has(row.request.id)) byRequest.set(row.request.id, row as never);
  }
  const open = [...byRequest.values()];
  // Name only what is shown; the rest are counted.
  const oldest = open.slice(0, KIND_FETCH_LIMIT);
  const subjects = await loadApprovalSubjects(
    db,
    caller,
    oldest.map((d) => d.request)
  );
  const items = oldest.map((d): NeedsYouItem => {
    const { subject } = withSubject(d.request, subjects);
    const detail = !subject
      ? null
      : subject.kind === "eco"
        ? subject.ecoNumber
        : [subject.name, subject.revision && `Rev ${subject.revision}`].filter(Boolean).join(" · ");
    return {
      kind: "approval",
      key: `approval:${d.request.id}`,
      title: d.request.title,
      detail,
      href: "/approvals",
      since: d.createdAt,
    };
  });
  return { items, totals: { approval: open.length } };
}

/**
 * ECOs no workflow governs, waiting for someone holding "Approve ECOs" to
 * decide them on the ECO itself. The Approvals page and its sidebar badge
 * count these as waiting on you, so Home does too (lib/eco-sign-off.ts).
 */
async function directEcoDecisions(db: ScopedDb, permissions: string[]): Promise<Loaded> {
  const ecos = await ecosAwaitingDirectDecision(db, permissions);
  const items = ecos.slice(0, KIND_FETCH_LIMIT).map((e): NeedsYouItem => ({
    kind: "approval",
    key: `eco-decision:${e.id}`,
    title: e.title,
    detail: `${e.ecoNumber} · Waiting for a decision`,
    href: `/ecos/${e.id}`,
    since: e.updatedAt,
  }));
  return { items, totals: { approval: ecos.length } };
}

/** Your ECOs that came back, or are approved and wait on implementing. Needs eco.edit to act. */
async function ownEcos(db: ScopedDb, caller: NeedsYouCaller, permissions: string[]) {
  if (!hasPermission(permissions, PERMISSIONS.ECO_EDIT)) return none;
  const read = (status: "REJECTED" | "APPROVED") =>
    db
      .from("ecos")
      .select("id, ecoNumber, title, updatedAt", { count: "exact" })
      .eq("createdById", caller.id)
      .eq("status", status)
      .is("deletedAt", null)
      .order("updatedAt", { ascending: true })
      .limit(KIND_FETCH_LIMIT);
  const [rejected, approved] = (await Promise.all([read("REJECTED"), read("APPROVED")])).map((r) =>
    mustRead(r, "your ECOs")
  );
  type Row = { id: string; ecoNumber: string; title: string; updatedAt: string };
  const toItems = (kind: "eco-rejected" | "eco-approved", rows: Row[] | null) =>
    (rows ?? []).map((e): NeedsYouItem => ({
      kind,
      key: `${kind}:${e.id}`,
      title: e.title,
      detail: `${e.ecoNumber} · ${kind === "eco-rejected" ? "Sent back" : "Approved, ready to implement"}`,
      href: `/ecos/${e.id}`,
      since: e.updatedAt,
    }));
  return {
    items: [
      ...toItems("eco-rejected", rejected.data as Row[] | null),
      ...toItems("eco-approved", approved.data as Row[] | null),
    ],
    totals: { "eco-rejected": rejected.count ?? 0, "eco-approved": approved.count ?? 0 },
  };
}

/** Files you have held for a week or more. A file in a folder you can no longer open is not named. */
async function staleCheckouts(db: ScopedDb, caller: NeedsYouCaller, now: Date): Promise<Loaded> {
  const { data, count } = mustRead(
    await db
      .from("files")
      .select("id, name, checkedOutAt, folderId, folder:folders!files_folderId_fkey(name)", {
        count: "exact",
      })
      .eq("checkedOutById", caller.id)
      .eq("isCheckedOut", true)
      .is("deletedAt", null)
      .lte("checkedOutAt", daysFromNow(-STALE_CHECKOUT_DAYS, now))
      .order("checkedOutAt", { ascending: true })
      .limit(KIND_FETCH_LIMIT),
    "your checked-out files"
  );
  type Row = {
    id: string;
    name: string;
    checkedOutAt: string;
    folderId: string;
    folder: { name: string } | { name: string }[] | null;
  };
  const rows = (data ?? []) as Row[];
  if (rows.length === 0) return none;
  const scope = await getFolderAccessScope(caller);
  const items = rows
    .filter((f) => canViewFolder(scope, f.folderId))
    .map((f): NeedsYouItem => {
      const folder = Array.isArray(f.folder) ? f.folder[0]?.name : f.folder?.name;
      return {
        kind: "checkout",
        key: `checkout:${f.id}`,
        title: f.name,
        detail: folder ? `Checked out · ${folder}` : "Checked out",
        href: `/vault?view=checkouts&fileId=${f.id}`,
        since: f.checkedOutAt,
      };
    });
  // Hidden ones still count: they are yours to check in, from the vault.
  return { items, totals: { checkout: count ?? rows.length } };
}

/** Open issues you own. Only while the workspace has Issues on. */
async function ownIssues(db: ScopedDb, caller: NeedsYouCaller, sections: SectionSwitches) {
  if (!sections.issues) return none;
  const { data, count } = mustRead(
    await db
      .from("issues")
      .select("id, number, title, createdAt", { count: "exact" })
      .eq("ownerId", caller.id)
      .not("status", "in", `(${ISSUE_CLOSED_STATUSES.join(",")})`)
      .is("deletedAt", null)
      .order("createdAt", { ascending: true })
      .limit(KIND_FETCH_LIMIT),
    "your issues"
  );
  type Row = { id: string; number: number; title: string; createdAt: string };
  const items = ((data ?? []) as Row[]).map((i): NeedsYouItem => ({
    kind: "issue",
    key: `issue:${i.id}`,
    title: i.title,
    detail: `Issue #${i.number} · You own it`,
    href: `/issues/${i.id}`,
    since: i.createdAt,
  }));
  return { items, totals: { issue: count ?? items.length } };
}

/**
 * Projects you lead that are due within two weeks or past due and not in a
 * finished stage. Only with Projects on and `project.view`, which is also
 * what lets someone lead one.
 */
async function dueProjects(
  db: ScopedDb,
  caller: NeedsYouCaller,
  permissions: string[],
  sections: SectionSwitches,
  today: string
): Promise<Loaded> {
  if (!sections.projects || !hasPermission(permissions, PERMISSIONS.PROJECT_VIEW)) return none;
  const [{ data }, { data: stageRows }] = (
    await Promise.all([
      db
        .from("projects")
        .select("id, name, targetDate, stageId")
        .eq("leadId", caller.id)
        .is("archivedAt", null)
        .lte("targetDate", addDays(today, PROJECT_DUE_DAYS))
        .order("targetDate", { ascending: true })
        .limit(50),
      // A workspace's stage list is a board's columns: a handful, never near the cap.
      db.from("project_stages").select("id, name, isDone").limit(500),
    ])
  ).map((r) => mustRead(r, "your projects"));
  type Row = { id: string; name: string; targetDate: string; stageId: string };
  type Stage = { id: string; name: string; isDone: boolean };
  const stages = new Map(((stageRows ?? []) as Stage[]).map((s) => [s.id, s]));
  const items = ((data ?? []) as Row[])
    .map((p) => ({ ...p, stage: stages.get(p.stageId) }))
    .filter((p) => !p.stage?.isDone)
    .map((p): NeedsYouItem => {
      const overdue = p.targetDate < today;
      return {
        kind: overdue ? "project-overdue" : "project-due",
        key: `project:${p.id}`,
        title: p.name,
        detail: [p.stage?.name, overdue ? "Past its target date" : "Target date soon"]
          .filter(Boolean)
          .join(" · "),
        href: `/projects?project=${p.id}`,
        since: p.targetDate,
      };
    });
  return { items, totals: {} };
}

/**
 * `today` is the workspace's (docs/plans/timezones.md, rule 3): whether a
 * project is late is the same answer for everyone and for the digest email.
 * `now` is the moment, for how long something has waited.
 */
export async function loadNeedsYou(
  db: ScopedDb,
  caller: NeedsYouCaller,
  sections: SectionSwitches,
  { now, today }: { now: Date; today: string }
): Promise<NeedsYouList> {
  const permissions = (caller.role.permissions as string[]) ?? [];
  const parts = await Promise.all([
    approvals(db, caller),
    directEcoDecisions(db, permissions),
    ownEcos(db, caller, permissions),
    staleCheckouts(db, caller, now),
    ownIssues(db, caller, sections),
    dueProjects(db, caller, permissions, sections, today),
  ]);
  // Two sources feed some kinds (approvals: workflow decisions and direct
  // ECO decisions), so totals add up rather than overwrite.
  const totals: Partial<Record<NeedsYouKind, number>> = {};
  for (const part of parts) {
    for (const [kind, n] of Object.entries(part.totals) as [NeedsYouKind, number][]) {
      totals[kind] = (totals[kind] ?? 0) + n;
    }
  }
  return arrangeNeedsYou(
    parts.flatMap((p) => p.items),
    totals
  );
}
