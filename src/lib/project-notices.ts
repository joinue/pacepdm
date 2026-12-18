// The project board's reminder job: what it loads, what it says, and how it
// makes sure each notice goes out once.
//
// Server only. `planNotices` in lib/project-reminders.ts decides which notices
// are due, from plain data and a clock it is handed; this file is the part
// around it that touches the database and sends.
//
// Run hourly by /api/cron/project-reminders. For each workspace with
// reporting switched on:
//
//   1. Outside its working hours, stop before reading anything.
//   2. Load its live cards, their recent updates and its people; ask the
//      planner what is due.
//   3. Drop what has already been sent (`project_notices_sent`).
//   4. For each notice left: claim it with an insert, and send only if the
//      insert won. Two overlapping runs therefore cannot both send — the same
//      pattern as /api/cron/approval-reminders and its `approval_reminders`.
//
// A send that fails after the claim is not retried. `notify()` records the
// email error on the notification, the in-app row is still there, and a
// reminder that went missing is caught by the next day's chase digest; a
// duplicate would not be caught by anything.
//
// A dry run does steps 1 to 3 and then returns what it would have sent, to
// whom, without claiming or sending. It also covers workspaces whose
// reporting is still off, as if it were switched on at this moment — which is
// how a workspace checks its recipients before turning reporting on.
//
// See docs/plans/project-board.md, section 5.

import { enabledSections } from "@/lib/workspace-sections";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createScopedDb, type ScopedDb } from "@/lib/tenant-db";
import { notify } from "@/lib/notifications";
import { log } from "@/lib/log";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import type { EmailSection } from "@/lib/email/templates";
import {
  firstDueFor,
  planNotices,
  remindersPaused,
  reportingSettingsFrom,
  updatesNeededAfter,
  withinWorkHours,
  type NoticeKind,
  type PlannedNotice,
  type ReportingCard,
  type ReportingPerson,
  type ReportingSettings,
} from "@/lib/project-reminders";
import { isTimeZone, localMoment, onWorkspaceClock } from "@/lib/timezone";
import {
  CHANGE_COLUMNS,
  PROJECT_COLUMNS,
  UPDATE_COLUMNS,
  listItems,
  listProjects,
  projectLink,
  type ProjectRow,
} from "@/lib/project-store";

// ─── What a run reports back ────────────────────────────────────────────────

export interface NoticeMessage {
  title: string;
  /** One line. This is the whole in-app notification. */
  message: string;
  link: string;
  /** The card a single-card notice is about, so opening it marks the notice read. */
  refId?: string;
  /** Lists under the message, in the email only. */
  sections?: EmailSection[];
}

interface Preview extends NoticeMessage {
  kind: NoticeKind;
  forDate: string;
  to: string;
  toId: string;
}

export interface TenantRun {
  tenantId: string;
  reportingEnabled: boolean;
  insideWorkHours: boolean;
  /** The most recent deadline that has passed, in the workspace's timezone. */
  deadline: string | null;
  sent: number;
  alreadySent: number;
  skipped: Array<{ kind: NoticeKind; to: string | null; reason: string }>;
  /** Dry run only: every notice a real run would send now. */
  wouldSend?: Preview[];
  note?: string;
  errors?: string[];
}

export interface ReminderRun {
  at: string;
  dryRun: boolean;
  tenants: TenantRun[];
  errors?: string[];
}

// ─── Wording ────────────────────────────────────────────────────────────────

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Fri 8 Jan" — a deadline, where the weekday is the point. */
export function shortDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${DAYS[dow]} ${day} ${MONTHS[month - 1]}`;
}

/** "15 Mar 2027" — a target date, where the year can matter. */
export function longDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** One line of someone's free text: whitespace collapsed, cut if it runs on. */
function clip(text: string | null | undefined, max = 280): string {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** "A, B and C", or "A, B, C and 4 more" past five. */
function listOf(items: string[], max = 5): string {
  if (items.length <= 1) return items.join("");
  if (items.length > max) {
    return `${items.slice(0, max).join(", ")} and ${items.length - max} more`;
  }
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const MAX_LINES = 40;

/** A section, dropped when empty and capped so one busy week cannot make an email endless. */
function section(heading: string, lines: string[]): EmailSection[] {
  if (lines.length === 0) return [];
  if (lines.length <= MAX_LINES) return [{ heading, lines }];
  return [
    {
      heading,
      lines: [...lines.slice(0, MAX_LINES), `…and ${lines.length - MAX_LINES} more on the board`],
    },
  ];
}

// ─── The board as the job sees it ───────────────────────────────────────────

interface Stage {
  name: string;
  isDone: boolean;
}

export interface Board {
  settings: ReportingSettings;
  /** Today's date in the workspace's timezone. */
  today: string;
  /** Live cards by id. Archived ones are added as the digest needs their names. */
  projects: Map<string, ProjectRow>;
  stages: Map<string, Stage>;
  people: Map<string, ReportingPerson & { fullName: string | null }>;
}

const personName = (board: Board, id: string | null | undefined): string =>
  (id && board.people.get(id)?.fullName) || "someone no longer here";

const projectName = (board: Board, id: string): string =>
  board.projects.get(id)?.name ?? "a project";

const stageName = (board: Board, id: string | null | undefined): string =>
  (id && board.stages.get(id)?.name) || "a stage since removed";

/** A lead the job can actually reach: active, and able to open the board. */
function leadOf(board: Board, project: ProjectRow | undefined) {
  const lead = project?.leadId ? board.people.get(project.leadId) : undefined;
  return lead && lead.active && lead.canView ? lead : null;
}

const byName = (board: Board, ids: readonly string[]): ProjectRow[] =>
  ids
    .map((id) => board.projects.get(id))
    .filter((project): project is ProjectRow => project !== undefined)
    .sort((a, b) => a.name.localeCompare(b.name));

// ─── The four messages ──────────────────────────────────────────────────────

export function reminderMessage(notice: PlannedNotice, board: Board): NoticeMessage | null {
  const cards = byName(board, notice.projectIds);
  if (cards.length === 0) return null;
  const due = shortDate(notice.forDate);

  // Someone covering for a lead who has paused their reminders is told whose
  // card it is, or the reminder reads as a mistake.
  const lines = cards.map((card) =>
    card.leadId && card.leadId !== notice.recipientId
      ? `${card.name} (covering for ${personName(board, card.leadId)})`
      : card.name
  );

  if (cards.length === 1) {
    return {
      title: `Weekly update missing: ${cards[0].name}`,
      message:
        `The weekly update for ${lines[0]} was due ${due} and has not been posted. ` +
        `"No change" counts as an update.`,
      link: projectLink(cards[0].id),
      refId: cards[0].id,
    };
  }
  return {
    title: `Weekly updates missing on ${cards.length} projects`,
    message:
      `Weekly updates were due ${due} and have not been posted for ${listOf(lines)}. ` +
      `"No change" counts as an update.`,
    link: "/projects",
    sections: section("Updates missing", lines),
  };
}

export function chaseMessage(notice: PlannedNotice, board: Board): NoticeMessage | null {
  const missing = byName(board, notice.projectIds);
  const noLead = byName(board, notice.noLeadProjectIds);
  if (missing.length === 0 && noLead.length === 0) return null;

  const missingLines = missing.map((card) => {
    const lead = leadOf(board, card);
    if (!lead) return `${card.name} — no lead`;
    if (!remindersPaused(lead, board.today)) return `${card.name} — ${personName(board, lead.id)}`;
    const cover = lead.remindersCoverId ? board.people.get(lead.remindersCoverId) : undefined;
    const covering =
      cover && cover.active ? `cover ${personName(board, cover.id)}` : "nobody covering";
    return (
      `${card.name} — ${personName(board, lead.id)} ` +
      `(reminders paused until ${longDate(lead.remindersPausedUntil!)}, ${covering})`
    );
  });
  const noLeadLines = noLead.map((card) =>
    card.leadId ? `${card.name} (was ${personName(board, card.leadId)})` : card.name
  );

  const parts: string[] = [];
  if (missing.length > 0) {
    parts.push(
      `${plural(missing.length, "project")} still ${missing.length === 1 ? "has" : "have"} ` +
        `no weekly update for the deadline of ${shortDate(notice.forDate)}.`
    );
  }
  if (noLead.length > 0) {
    parts.push(
      `${plural(noLead.length, "project")} ${noLead.length === 1 ? "has" : "have"} no lead, ` +
        `so nobody is reminded about ${noLead.length === 1 ? "it" : "them"}.`
    );
  }

  return {
    title:
      missing.length > 0
        ? `${plural(missing.length, "weekly update")} still missing`
        : `${plural(noLead.length, "project")} with no lead`,
    message: parts.join(" "),
    link: "/projects",
    sections: [...section("Still missing", missingLines), ...section("No lead", noLeadLines)],
  };
}

export function escalationMessage(notice: PlannedNotice, board: Board): NoticeMessage | null {
  const cards = byName(board, notice.projectIds);
  if (cards.length === 0) return null;
  const weeks = board.settings.missedWeeksToEscalate;
  const run = `${plural(weeks, "weekly update")} in a row`;
  const latest = shortDate(notice.forDate);
  const leadLabel = (card: ProjectRow) => {
    const lead = leadOf(board, card);
    return lead ? `lead ${personName(board, lead.id)}` : "no lead";
  };

  if (cards.length === 1) {
    return {
      title: `${cards[0].name} has missed ${run}`,
      message:
        `${cards[0].name} (${leadLabel(cards[0])}) has had no weekly update for ` +
        `${plural(weeks, "deadline")} in a row, the latest on ${latest}.`,
      link: projectLink(cards[0].id),
      refId: cards[0].id,
    };
  }
  return {
    title: `${cards.length} projects have missed ${run}`,
    message:
      `${cards.length} projects have had no weekly update for ` +
      `${plural(weeks, "deadline")} in a row, the latest on ${latest}.`,
    link: "/projects",
    sections: section(
      "No update",
      cards.map((card) => `${card.name} — ${leadLabel(card)}`)
    ),
  };
}

interface UpdateRow {
  projectId: string;
  authorId: string | null;
  changed: string;
  next: string | null;
  blockedOrDecision: string | null;
  noChange: boolean;
  createdAt: string;
}

interface ChangeRow {
  projectId: string;
  kind: string;
  fromValue: string | null;
  toValue: string | null;
  reason: string | null;
  approvedById: string | null;
  changedById: string | null;
  createdAt: string;
}

/** What happened on the board in the week a digest covers. */
export interface Week {
  updates: UpdateRow[];
  changes: ChangeRow[];
}

export function digestMessage(
  notice: PlannedNotice,
  board: Board,
  week: Week
): NoticeMessage | null {
  const active = [...board.projects.values()].filter(
    (project) => !project.archivedAt && board.stages.get(project.stageId)?.isDone !== true
  );
  // An empty board with a quiet week is not news.
  if (active.length === 0 && week.updates.length === 0 && week.changes.length === 0) return null;

  const sorted = [...active].sort((a, b) => a.name.localeCompare(b.name));
  const leadLabel = (card: ProjectRow) => {
    const lead = leadOf(board, card);
    return lead ? personName(board, lead.id) : "no lead";
  };
  const cardLine = (card: ProjectRow) =>
    `${card.name} — ${leadLabel(card)}, ${stageName(board, card.stageId)}, ` +
    `target ${longDate(card.targetDate)}`;

  // The newest update per card: what it reports now, not every correction.
  const latest = new Map<string, UpdateRow>();
  for (const update of [...week.updates].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))) {
    if (!latest.has(update.projectId)) latest.set(update.projectId, update);
  }
  const reported = [...latest.values()].sort((a, b) =>
    projectName(board, a.projectId).localeCompare(projectName(board, b.projectId))
  );

  const blocked = sorted.filter((card) => card.health === "BLOCKED");
  const atRisk = sorted.filter((card) => card.health === "AT_RISK");
  const dateMoves = week.changes.filter((change) => change.kind === "TARGET_DATE");
  const stageMoves = week.changes.filter((change) => change.kind === "STAGE");
  const stale = byName(board, notice.projectIds);
  const weeks = board.settings.missedWeeksToEscalate;
  const updatedCount = active.filter((card) => latest.has(card.id)).length;

  const counts = [
    `${updatedCount} updated this week`,
    `${blocked.length} blocked`,
    `${atRisk.length} at risk`,
  ];
  if (dateMoves.length > 0) counts.push(`${plural(dateMoves.length, "target date")} moved`);
  if (stale.length > 0) {
    counts.push(`${stale.length} with no update for ${plural(weeks, "week")} or more`);
  }

  return {
    title: "Weekly project digest",
    message: `${plural(active.length, "active project")}: ${counts.join(", ")}.`,
    link: "/projects",
    sections: [
      ...section(
        "Blocking it, or a decision is needed",
        reported
          .filter((update) => clip(update.blockedOrDecision) !== "")
          .map(
            (update) =>
              `${projectName(board, update.projectId)} (${personName(board, update.authorId)}): ` +
              clip(update.blockedOrDecision)
          )
      ),
      ...section("Blocked", blocked.map(cardLine)),
      ...section("At risk", atRisk.map(cardLine)),
      ...section(
        "Target dates moved",
        dateMoves.map(
          (change) =>
            `${projectName(board, change.projectId)}: ` +
            `${change.fromValue ? longDate(change.fromValue) : "?"} → ` +
            `${change.toValue ? longDate(change.toValue) : "?"}. ` +
            `${clip(change.reason, 200)} (${personName(board, change.changedById)})`
        )
      ),
      ...section(
        "Stage moves",
        stageMoves.map((change) => {
          const moved =
            `${projectName(board, change.projectId)}: ${stageName(board, change.fromValue)} → ` +
            `${stageName(board, change.toValue)}, approved by ` +
            personName(board, change.approvedById);
          return change.changedById && change.changedById !== change.approvedById
            ? `${moved} (moved by ${personName(board, change.changedById)})`
            : moved;
        })
      ),
      ...section(
        `No update for ${plural(weeks, "week")} or more`,
        stale.map((card) => `${card.name} — ${leadLabel(card)}`)
      ),
      ...section(
        "Updates this week",
        reported.map((update) => {
          const said = `${projectName(board, update.projectId)} (${personName(board, update.authorId)}): ${clip(update.changed)}`;
          return clip(update.next) ? `${said} Next: ${clip(update.next)}` : said;
        })
      ),
    ],
  };
}

// ─── Loading ────────────────────────────────────────────────────────────────

async function loadBoard(
  db: ScopedDb,
  settings: ReportingSettings,
  now: Date
): Promise<{ board: Board; cards: ReportingCard[] }> {
  const [projects, stageRows, users, roles] = await Promise.all([
    listProjects(db, null),
    listItems(db, "project_stages", true),
    selectAll<Record<string, unknown>>((from, to) =>
      db
        .from("tenant_users")
        .select("id, fullName, isActive, roleId, remindersPausedUntil, remindersCoverId")
        .order("id")
        .range(from, to)
    ),
    db.from("roles").select("id, permissions"),
  ]);
  if (roles.error) throw new Error(`Could not load the workspace's roles: ${roles.error.message}`);

  const held = new Map<string, string[]>();
  for (const role of (roles.data ?? []) as Array<{ id: string; permissions: unknown }>) {
    held.set(role.id, Array.isArray(role.permissions) ? (role.permissions as string[]) : []);
  }

  const people: Board["people"] = new Map();
  for (const user of users) {
    const permissions = held.get(String(user.roleId)) ?? [];
    people.set(String(user.id), {
      id: String(user.id),
      fullName: typeof user.fullName === "string" ? user.fullName : null,
      active: user.isActive === true,
      canView: hasPermission(permissions, PERMISSIONS.PROJECT_VIEW),
      canEdit: hasPermission(permissions, PERMISSIONS.PROJECT_EDIT),
      remindersPausedUntil:
        typeof user.remindersPausedUntil === "string" ? user.remindersPausedUntil : null,
      remindersCoverId: typeof user.remindersCoverId === "string" ? user.remindersCoverId : null,
    });
  }

  const stages = new Map<string, Stage>(
    stageRows.map((stage) => [stage.id, { name: stage.name, isDone: stage.isDone === true }])
  );

  // Only cards that still owe updates go to the planner: not finished ones.
  const owing = projects.filter((project) => stages.get(project.stageId)?.isDone !== true);
  const deadlines = await selectAllIn<{ projectId: string; dueFor: string }>(
    owing.map((project) => project.id),
    (chunk, from, to) =>
      db
        .from("project_updates")
        .select("projectId, dueFor")
        .in("projectId", chunk)
        .gt("dueFor", updatesNeededAfter(now, settings))
        .order("createdAt")
        .range(from, to)
  );
  const byProject = new Map<string, string[]>();
  for (const row of deadlines) {
    byProject.set(row.projectId, [...(byProject.get(row.projectId) ?? []), row.dueFor]);
  }

  return {
    board: {
      settings,
      today: localMoment(now, settings.timezone).date,
      projects: new Map(projects.map((project) => [project.id, project])),
      stages,
      people,
    },
    cards: owing.map((project) => ({
      id: project.id,
      leadId: project.leadId,
      // Every card made through the API has one. A row without it is treated
      // as a card created when it says it was.
      firstDueFor: project.firstDueFor ?? firstDueFor(new Date(project.createdAt), settings),
      updateDeadlines: byProject.get(project.id) ?? [],
    })),
  };
}

/** The week a digest covers. Also fills in the names of cards archived since. */
async function loadWeek(
  db: ScopedDb,
  board: Board,
  window: { from: Date; to: Date }
): Promise<Week> {
  const from = window.from.toISOString();
  const to = window.to.toISOString();
  const [updates, changes] = await Promise.all([
    selectAll<UpdateRow>((start, end) =>
      db
        .from("project_updates")
        .select(UPDATE_COLUMNS)
        .gte("createdAt", from)
        .lt("createdAt", to)
        .order("createdAt")
        .range(start, end)
    ),
    selectAll<ChangeRow>((start, end) =>
      db
        .from("project_changes")
        .select(CHANGE_COLUMNS)
        .gte("createdAt", from)
        .lt("createdAt", to)
        .order("createdAt")
        .range(start, end)
    ),
  ]);

  const unknown = [...updates, ...changes]
    .map((row) => row.projectId)
    .filter((id) => !board.projects.has(id));
  if (unknown.length > 0) {
    const archived = await selectAllIn<ProjectRow>(unknown, (chunk, start, end) =>
      db.from("projects").select(PROJECT_COLUMNS).in("id", chunk).order("id").range(start, end)
    );
    for (const project of archived) board.projects.set(project.id, project);
  }

  return { updates, changes };
}

// ─── Running ────────────────────────────────────────────────────────────────

const keyOf = (notice: { kind: string; forDate: string; recipientId: string }) =>
  `${notice.kind}|${notice.forDate}|${notice.recipientId}`;

function messageFor(notice: PlannedNotice, board: Board, week: Week | null): NoticeMessage | null {
  switch (notice.kind) {
    case "REMINDER":
      return reminderMessage(notice, board);
    case "CHASE":
      return chaseMessage(notice, board);
    case "ESCALATION":
      return escalationMessage(notice, board);
    case "DIGEST":
      return week ? digestMessage(notice, board, week) : null;
  }
}

/**
 * A dry run for one workspace, for the settings page's preview: every notice
 * a run at `now` would send, to whom, with what it would say. Claims nothing
 * and sends nothing. Like the cron's own dry run, a workspace with reporting
 * off is shown as if it were switched on at this moment.
 *
 * `row` must be the workspace's own `project_settings` row, read through its
 * scoped client: its `tenantId` is what scopes everything after.
 */
export function previewForTenant(
  raw: SupabaseClient,
  row: Record<string, unknown>,
  now: Date
): Promise<TenantRun> {
  return runForTenant(raw, row, { now, dryRun: true });
}

async function runForTenant(
  raw: SupabaseClient,
  row: Record<string, unknown>,
  options: { now: Date; dryRun: boolean }
): Promise<TenantRun> {
  const tenantId = String(row.tenantId);
  const reportingEnabled = row.reportingEnabled === true;
  const result: TenantRun = {
    tenantId,
    reportingEnabled,
    insideWorkHours: false,
    deadline: null,
    sent: 0,
    alreadySent: 0,
    skipped: [],
  };
  if (options.dryRun) result.wouldSend = [];

  if (!isTimeZone(row.timezone)) {
    result.note = "No timezone is set, so nothing can be scheduled.";
    return result;
  }

  const settings = reportingSettingsFrom(row);
  if (!reportingEnabled) {
    // Only reachable in a dry run. Shown as if reporting were switched on at
    // this moment, which is what would start the clock.
    settings.reportingSince = new Date();
    result.note = "Reporting is off. Shown as if it were switched on now.";
  }

  result.insideWorkHours = withinWorkHours(options.now, settings);
  if (!result.insideWorkHours) return result;

  const db = createScopedDb(tenantId, raw);
  const { board, cards } = await loadBoard(db, settings, options.now);
  const plan = planNotices({ now: options.now, settings, cards, people: board.people });
  result.deadline = plan.deadline;
  result.skipped = plan.skipped.map((skip) => ({
    kind: skip.kind,
    to: skip.recipientId ? personName(board, skip.recipientId) : null,
    reason: skip.reason,
  }));
  if (plan.notices.length === 0) return result;

  // Paged (src/lib/paged-query.ts): every recipient's claim for these dates
  // across the tenant, and a claim missed here is a notice sent twice.
  let claimed: Array<{ kind: string; forDate: string; recipientId: string }>;
  try {
    claimed = await selectAllIn(
      [...new Set(plan.notices.map((notice) => notice.forDate))],
      (chunk, from, to) =>
        db
          .from("project_notices_sent")
          .select("kind, forDate, recipientId")
          .in("forDate", chunk)
          .order("forDate")
          .order("kind")
          .order("recipientId")
          .range(from, to)
    );
  } catch (err) {
    throw new Error(
      `Could not read what has already been sent: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  const sentAlready = new Set(claimed.map(keyOf));
  const pending = plan.notices.filter((notice) => !sentAlready.has(keyOf(notice)));
  result.alreadySent = plan.notices.length - pending.length;

  const digest = pending.find((notice) => notice.kind === "DIGEST");
  const week = digest?.window ? await loadWeek(db, board, digest.window) : null;

  const errors: string[] = [];
  for (const notice of pending) {
    const to = personName(board, notice.recipientId);
    const message = messageFor(notice, board, week);
    if (!message) {
      result.skipped.push({ kind: notice.kind, to, reason: "Nothing to report." });
      continue;
    }

    if (options.dryRun) {
      result.wouldSend!.push({
        kind: notice.kind,
        forDate: notice.forDate,
        to,
        toId: notice.recipientId,
        ...message,
      });
      continue;
    }

    // The claim. The primary key is (tenant, kind, date, recipient), so of two
    // runs that reach this line together exactly one insert succeeds.
    const { error: claimError } = await db.from("project_notices_sent").insert({
      kind: notice.kind,
      forDate: notice.forDate,
      recipientId: notice.recipientId,
      sentAt: new Date().toISOString(),
    });
    if (claimError) {
      if (`${claimError.code ?? ""}`.startsWith("235")) result.alreadySent += 1;
      else errors.push(`claim ${notice.kind} for ${to}: ${claimError.message}`);
      continue;
    }

    try {
      await notify({
        tenantId,
        userIds: [notice.recipientId],
        title: message.title,
        message: message.message,
        type: "project",
        link: message.link,
        refId: message.refId,
        emailSections: message.sections,
      });
      result.sent += 1;
    } catch (err) {
      errors.push(
        `send ${notice.kind} to ${to}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (errors.length > 0) result.errors = errors;
  return result;
}

/**
 * One pass of the reminder job over every workspace.
 *
 * `raw` is the service-role client: the sweep is cross-tenant by nature, and
 * everything after the first query goes through a client scoped to the one
 * workspace being handled. A failure in one workspace is logged and reported,
 * and does not stop the rest.
 */
/**
 * Of these workspaces, the ones whose settings have the Projects section off,
 * and each one's settings, for its zone (`onWorkspaceClock`).
 */
async function workspaceSettings(
  raw: SupabaseClient,
  tenantIds: string[]
): Promise<{ off: Set<string>; settings: Map<string, unknown> }> {
  const off = new Set<string>();
  const settings = new Map<string, unknown>();
  const unique = [...new Set(tenantIds)];
  for (let i = 0; i < unique.length; i += 100) {
    const { data, error } = await raw
      .from("tenants")
      .select("id, settings")
      .in("id", unique.slice(i, i + 100))
      .limit(100);
    // Failing open would email a workspace that asked for silence.
    if (error) throw new Error(`Could not read the workspaces' settings: ${error.message}`);
    for (const tenant of (data ?? []) as Array<{ id: string; settings: unknown }>) {
      if (!enabledSections(tenant.settings).projects) off.add(tenant.id);
      settings.set(tenant.id, tenant.settings);
    }
  }
  return { off, settings };
}

export async function runProjectReminders(
  raw: SupabaseClient,
  options: { now: Date; dryRun: boolean }
): Promise<ReminderRun> {
  const sweep = raw.from("project_settings").select("*");
  const { data, error } = await (options.dryRun ? sweep : sweep.eq("reportingEnabled", true));
  if (error) throw new Error(`Could not read the reporting settings: ${error.message}`);

  const run: ReminderRun = { at: options.now.toISOString(), dryRun: options.dryRun, tenants: [] };
  const errors: string[] = [];

  // A workspace that has switched Projects off gets none of its emails,
  // whatever its reporting settings still say (lib/workspace-sections.ts).
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const { off: switchedOff, settings: tenantSettings } = await workspaceSettings(
    raw,
    rows.map((row) => String(row.tenantId))
  );

  for (const row of rows) {
    if (switchedOff.has(String(row.tenantId))) continue;
    try {
      // On the workspace's clock: its own zone once it has one.
      const onClock = onWorkspaceClock(row, tenantSettings.get(String(row.tenantId)));
      run.tenants.push(await runForTenant(raw, onClock, options));
    } catch (err) {
      const tenantId = String(row.tenantId);
      log.error("project reminders failed for a workspace", err, {
        tenantId,
        route: "cron/project-reminders",
      });
      errors.push(`${tenantId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (errors.length > 0) run.errors = errors;
  return run;
}
