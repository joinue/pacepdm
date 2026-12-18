// The server side of the project board: how a card is read, and the only
// functions that change its target date, its health and its stage.
//
// Server only. The constants the card and the forms share live in
// lib/projects.ts, which is client-safe; nothing here may be imported from a
// client component.
//
// Two rules this file exists to hold in one place (docs/plans/project-board.md):
//
//   1. Every read of a project goes through `loadProject` or `listProjects`.
//      Today they only scope to the tenant. They are where "only the cards I
//      am on" will go when outside people are let onto the board, so that it
//      is a change in one place rather than in every route.
//
//   2. A target date, a health and a stage are each changed by exactly one
//      function — `changeTargetDate`, `setHealth`, `changeStage`. Each writes
//      the card's history, the audit log, and whatever notification the
//      change owes. A route that updated one of those columns directly would
//      skip all three.

import { v4 as newId } from "uuid";
import { badRequest, conflict, forbidden, notFound, type TenantUser } from "@/lib/api-route";
import type { ScopedDb } from "@/lib/tenant-db";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { log } from "@/lib/log";
import { notify, sideEffect } from "@/lib/notifications";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { ilikeExact } from "@/lib/validation";
import {
  DATE_REASON_MAX,
  DEFAULT_PROJECT_TYPE,
  PROJECT_TONES,
  customColourOf,
  isProjectTone,
  projectHref,
  type ProjectChangeKind,
  type ProjectHealth,
  type ReportingFormState,
  type ReportingFormValues,
} from "@/lib/projects";
import {
  firstDueFor,
  latestPassedDeadline,
  minutesOf,
  remindersPaused,
  reportingSettingsFrom,
  scheduleFrom,
  updateOverdue,
  type ReportingSchedule,
  type ReportingSettings,
} from "@/lib/project-reminders";
import { addDays, isTimeZone, localMoment, onWorkspaceClock } from "@/lib/timezone";

// ─── Shapes ─────────────────────────────────────────────────────────────────

export const PROJECT_COLUMNS =
  "id, name, description, productLineId, stageId, leadId, health, sourcing, isAccessory, " +
  "customerName, targetDate, baselineTargetDate, firstDueFor, lastUpdateAt, createdById, " +
  "createdAt, updatedAt, archivedAt";

export const UPDATE_COLUMNS =
  "id, projectId, authorId, dueFor, health, changed, next, blockedOrDecision, noChange, " +
  "createdAt, editedAt";

export const CHANGE_COLUMNS =
  "id, projectId, kind, fromValue, toValue, reason, approvedById, changedById, createdAt";

export interface ProjectRow {
  id: string;
  name: string;
  description: string | null;
  productLineId: string;
  stageId: string;
  /** Null only when the person who led the card has been removed. */
  leadId: string | null;
  health: ProjectHealth;
  sourcing: string | null;
  isAccessory: boolean;
  customerName: string | null;
  targetDate: string;
  /** The date the card started reporting with; "was Mar 1" on the card. */
  baselineTargetDate: string;
  firstDueFor: string | null;
  lastUpdateAt: string | null;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface Person {
  id: string;
  fullName: string | null;
}

/** Where a notification about a card points: the board, with its drawer open. */
export const projectLink = projectHref;

const nameOf = (actor: TenantUser) => actor.fullName ?? "Someone";

// ─── Reading ────────────────────────────────────────────────────────────────

/**
 * One project, or a 404. Archived projects are returned too — the caller
 * decides what may be done to one.
 */
export async function loadProject(
  db: ScopedDb,
  tenantUser: TenantUser,
  projectId: string
): Promise<ProjectRow> {
  const { data, error } = await db
    .from("projects")
    .select(PROJECT_COLUMNS)
    .eq("id", projectId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the project: ${error.message}`);
  if (!data) throw notFound("That project does not exist");
  return data as ProjectRow;
}

/**
 * `viewer` is whoever the list is for. The reminder job has no person to ask
 * on behalf of and passes null, which will always mean every card.
 */
export async function listProjects(
  db: ScopedDb,
  viewer: TenantUser | null,
  options: { includeArchived?: boolean } = {}
): Promise<ProjectRow[]> {
  return selectAll<ProjectRow>((from, to) => {
    const query = db.from("projects").select(PROJECT_COLUMNS);
    return (options.includeArchived ? query : query.is("archivedAt", null))
      .order("createdAt")
      .range(from, to);
  });
}

/** A project as something outside the board names it: a picker, or a link on an update. */
export interface ProjectRef {
  id: string;
  name: string;
  archivedAt: string | null;
}

/**
 * The projects these ids name, for a record outside the board that points at
 * one. Archived ones too: an update about a project still says which, after
 * the card has left the board.
 *
 * The caller has already established that `viewer` holds `project.view`. A
 * project's name is only ever sent to someone who can open it.
 */
export async function projectRefs(
  db: ScopedDb,
  viewer: TenantUser,
  ids: readonly (string | null | undefined)[]
): Promise<Map<string, ProjectRef>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (wanted.length === 0) return new Map();
  const rows = await selectAllIn<ProjectRef>(wanted, (chunk, from, to) =>
    db.from("projects").select("id, name, archivedAt").in("id", chunk).order("id").range(from, to)
  );
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * The project a record outside the board is about to point at, or the reason
 * it may not: 403 for someone who cannot see the board, 400 for a project
 * that is not in this workspace.
 */
export async function linkableProject(
  db: ScopedDb,
  viewer: TenantUser,
  permissions: readonly string[],
  projectId: string
): Promise<ProjectRef> {
  if (!hasPermission([...permissions], PERMISSIONS.PROJECT_VIEW)) {
    throw forbidden("Linking to a project needs access to the project board.");
  }
  const project = (await projectRefs(db, viewer, [projectId])).get(projectId);
  if (!project) throw badRequest("That project does not exist.", { field: "projectId" });
  return project;
}

/** Contributors per project. The lead is not among them; it is `projects.leadId`. */
export async function membersOf(
  db: ScopedDb,
  projectIds: readonly string[]
): Promise<Map<string, string[]>> {
  const rows = await selectAllIn<{ projectId: string; tenantUserId: string }>(
    projectIds,
    (chunk, from, to) =>
      db
        .from("project_members")
        .select("projectId, tenantUserId")
        .in("projectId", chunk)
        .order("createdAt")
        .range(from, to)
  );
  const byProject = new Map<string, string[]>();
  for (const row of rows) {
    byProject.set(row.projectId, [...(byProject.get(row.projectId) ?? []), row.tenantUserId]);
  }
  return byProject;
}

/**
 * Names for the people a card refers to — including ones since deactivated,
 * whose updates and approvals are still on the record.
 */
export async function namesOf(
  db: ScopedDb,
  ids: readonly (string | null | undefined)[]
): Promise<Array<Person & { isActive: boolean }>> {
  const wanted = ids.filter((id): id is string => typeof id === "string" && id.length > 0);
  if (wanted.length === 0) return [];
  const rows = await selectAllIn<{ id: string; fullName: string | null; isActive: boolean }>(
    wanted,
    (chunk, from, to) =>
      db
        .from("tenant_users")
        .select("id, fullName, isActive")
        .in("id", chunk)
        .order("id")
        .range(from, to)
  );
  return rows.map((row) => ({
    id: row.id,
    fullName: row.fullName ?? null,
    isActive: row.isActive === true,
  }));
}

// ─── Settings ───────────────────────────────────────────────────────────────

export interface BoardSettings {
  schedule: ReportingSchedule;
  /** False, or no settings row at all, means the board sends nothing on a schedule. */
  reportingEnabled: boolean;
  /** Who hears the same day about a slipped date or a blocked card. */
  alertUserIds: string[];
  /** The whole configuration, as the reminder job reads it. */
  reporting: ReportingSettings;
}

const idList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** The reporting settings row, on the workspace's clock (`onWorkspaceClock`). */
async function settingsRow(db: ScopedDb): Promise<Record<string, unknown> | null> {
  const [settings, tenant] = await Promise.all([
    db.from("project_settings").select("*").maybeSingle(),
    db.from("tenants").select("settings").maybeSingle(),
  ]);
  if (settings.error)
    throw new Error(`Could not load the board's settings: ${settings.error.message}`);
  if (tenant.error)
    throw new Error(`Could not load the workspace's timezone: ${tenant.error.message}`);
  return onWorkspaceClock(
    (settings.data ?? null) as Record<string, unknown> | null,
    (tenant.data as { settings?: unknown } | null)?.settings
  );
}

export async function loadSettings(db: ScopedDb): Promise<BoardSettings> {
  const row = await settingsRow(db);
  return {
    schedule: scheduleFrom(row),
    reportingEnabled: row?.reportingEnabled === true,
    alertUserIds: idList(row?.alertUserIds),
    reporting: reportingSettingsFrom(row),
  };
}

/** The first deadline for a card that starts, or restarts, reporting now. */
export async function restartReporting(db: ScopedDb): Promise<string> {
  return firstDueFor(new Date(), (await loadSettings(db)).schedule);
}

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/**
 * The reporting settings as the settings form shows them: what is stored,
 * with the default for anything that is not. A workspace with no row yet sees
 * the defaults it would get, with reporting off and no timezone chosen.
 */
export async function loadReportingForm(db: ScopedDb): Promise<ReportingFormState> {
  const row = await settingsRow(db);
  const settings = reportingSettingsFrom(row);
  return {
    reportingEnabled: row?.reportingEnabled === true,
    reportingSince: settings.reportingSince?.toISOString() ?? null,
    timezone: isTimeZone(row?.timezone) ? row.timezone : "",
    updateDueDow: settings.updateDueDow,
    updateDueTime: clock(settings.updateDueMinutes),
    workdayStart: clock(settings.workdayStartMinutes),
    workdayEnd: clock(settings.workdayEndMinutes),
    leadReminderDow: settings.leadReminderDow,
    leadReminderTime: clock(settings.leadReminderMinutes),
    chaseDow: settings.chaseDow,
    chaseTime: clock(settings.chaseMinutes),
    digestDow: settings.digestDow,
    digestTime: clock(settings.digestMinutes),
    newCardGraceDays: settings.newCardGraceDays,
    missedWeeksToEscalate: settings.missedWeeksToEscalate,
    chaseUserIds: settings.chaseUserIds,
    escalateUserIds: settings.escalateUserIds,
    alertUserIds: idList(row?.alertUserIds),
    digestUserIds: settings.digestUserIds,
  };
}

const RECIPIENT_LISTS = [
  ["chaseUserIds", "the chase list"],
  ["escalateUserIds", "the escalation list"],
  ["alertUserIds", "the same-day alert list"],
  ["digestUserIds", "the weekly digest list"],
] as const;

/**
 * Save the reporting settings, creating the workspace's row the first time.
 *
 * Two things here are rules rather than plumbing:
 *
 *   - Switching reporting on stamps `reportingSince`. The clock starts there
 *     for every card, so a board that was filled in over a month is not told
 *     on day one that every card has missed four deadlines. Saving again while
 *     it is on leaves the stamp alone; switching it off and on restarts it.
 *   - Everyone on a recipient list must be able to see the board. A list
 *     emails card names, and the board is kept inside the people who hold
 *     `project.view`.
 */
export async function saveReportingForm(
  db: ScopedDb,
  actor: TenantUser,
  values: ReportingFormValues
): Promise<ReportingFormState> {
  // The zone is the workspace's (Admin → Settings), not this form's: the form
  // shows it and no longer saves one (docs/plans/timezones.md, Stage 3).
  // Reporting reads the workspace zone, else the one reporting kept before
  // there was a workspace zone, so switching on needs one of the two.
  const before0 = await settingsRow(db);
  const timezone = isTimeZone(before0?.timezone) ? before0.timezone : null;
  if (values.reportingEnabled && !timezone) {
    throw badRequest(
      "Set the workspace's timezone first, in Admin → Settings. Every reporting time is on that clock.",
      { field: "timezone" }
    );
  }
  const start = minutesOf(values.workdayStart);
  const end = minutesOf(values.workdayEnd);
  if (start === null || end === null || start >= end) {
    throw badRequest("Working hours must end after they start.", { field: "workdayEnd" });
  }

  const eligible = new Set((await eligiblePeople(db)).map((person) => person.id));
  const lists: Record<string, string[]> = {};
  for (const [key, name] of RECIPIENT_LISTS) {
    const ids = [...new Set(values[key])];
    const refused = ids.filter((id) => !eligible.has(id));
    if (refused.length > 0) {
      throw badRequest(
        `Everyone on ${name} must be an active member of this workspace who can see the project board.`,
        { field: key, notEligible: refused }
      );
    }
    lists[key] = ids;
  }

  const { data: existing, error: readError } = await db
    .from("project_settings")
    .select("*")
    .maybeSingle();
  if (readError) throw new Error(`Could not load the board's settings: ${readError.message}`);
  const before = (existing ?? null) as Record<string, unknown> | null;
  const wasOn = before?.reportingEnabled === true;
  const turningOn = values.reportingEnabled && !wasOn;

  const now = new Date().toISOString();
  const row: Record<string, unknown> = {
    reportingEnabled: values.reportingEnabled,
    updateDueDow: values.updateDueDow,
    updateDueTime: values.updateDueTime,
    workdayStart: values.workdayStart,
    workdayEnd: values.workdayEnd,
    leadReminderDow: values.leadReminderDow,
    leadReminderTime: values.leadReminderTime,
    chaseDow: values.chaseDow,
    chaseTime: values.chaseTime,
    digestDow: values.digestDow,
    digestTime: values.digestTime,
    newCardGraceDays: values.newCardGraceDays,
    missedWeeksToEscalate: values.missedWeeksToEscalate,
    ...lists,
    updatedAt: now,
  };
  if (turningOn) row.reportingSince = now;

  const update = async () => {
    const { error } = await db.from("project_settings").update(row);
    return error;
  };
  const insert = async () => {
    const { error } = await db.from("project_settings").insert({ ...row, createdAt: now });
    return error;
  };
  let failure = before ? await update() : await insert();
  // Two people saving a workspace's first settings at once: the second finds
  // the row the first just made.
  if (failure?.code === "23505") failure = await update();
  if (failure) throw new Error(`Could not save the board's settings: ${failure.message}`);

  await logAudit({
    tenantId: db.tenantId,
    userId: actor.id,
    action: turningOn
      ? "projectsettings.reporting_on"
      : wasOn && !values.reportingEnabled
        ? "projectsettings.reporting_off"
        : "projectsettings.edit",
    entityType: "project_settings",
    entityId: db.tenantId,
    details: {
      reportingEnabled: values.reportingEnabled,
      timezone,
      updateDue: `${values.updateDueDow} ${values.updateDueTime}`,
      recipients: Object.fromEntries(Object.entries(lists).map(([key, ids]) => [key, ids.length])),
    },
  });

  return loadReportingForm(db);
}

/**
 * The live cards whose weekly update is overdue right now.
 *
 * Empty while reporting is switched off: a workspace that has not asked for
 * weekly updates is not told its cards are late. Otherwise it is the rule the
 * lead's reminder uses (`updateOverdue`), so the mark on a card and the email
 * about it cannot disagree.
 */
/** A card's lead has paused their own reminders (section 5.5): until when, and who covers. */
export interface LeadRemindersPaused {
  /** The lead the pause belongs to. The card shows it only while they still lead it. */
  leadId: string;
  /** Inclusive, on the workspace's clock. */
  until: string;
  coverId: string | null;
}

/**
 * The leads of these cards whose reminders are paused today, by lead id.
 *
 * "Today" is the workspace's, and "paused" is `remindersPaused`, the rule the
 * reminder job itself uses, so a card never says paused while the job sends
 * the reminder anyway, or the other way round. A pause whose date has gone by
 * is simply not there. Shown whether or not reporting is switched on: it is
 * the lead's own statement that they are away.
 */
export async function leadPausesOf(
  db: ScopedDb,
  projects: readonly ProjectRow[],
  now: Date
): Promise<Map<string, LeadRemindersPaused>> {
  const leadIds = [
    ...new Set(projects.map((project) => project.leadId).filter((id): id is string => !!id)),
  ];
  if (leadIds.length === 0) return new Map();

  const { schedule } = await loadSettings(db);
  const today = localMoment(now, schedule.timezone).date;
  const rows = await selectAllIn<{
    id: string;
    remindersPausedUntil: string | null;
    remindersCoverId: string | null;
  }>(leadIds, (chunk, from, to) =>
    db
      .from("tenant_users")
      .select("id, remindersPausedUntil, remindersCoverId")
      .in("id", chunk)
      .not("remindersPausedUntil", "is", null)
      .order("id")
      .range(from, to)
  );

  const paused = new Map<string, LeadRemindersPaused>();
  for (const row of rows) {
    if (!row.remindersPausedUntil || !remindersPaused(row, today)) continue;
    paused.set(row.id, {
      leadId: row.id,
      until: row.remindersPausedUntil,
      coverId: row.remindersCoverId ?? null,
    });
  }
  return paused;
}

export async function overdueProjectIds(
  db: ScopedDb,
  projects: readonly ProjectRow[],
  now: Date
): Promise<Set<string>> {
  const { reportingEnabled, reporting } = await loadSettings(db);
  if (!reportingEnabled) return new Set();

  const stages = await listItems(db, "project_stages", true);
  const done = new Set(stages.filter((stage) => stage.isDone === true).map((stage) => stage.id));
  const owing = projects.filter((project) => !project.archivedAt && !done.has(project.stageId));
  if (owing.length === 0) return new Set();

  // Only updates counted toward the last deadline or a later one decide it.
  const since = addDays(latestPassedDeadline(now, reporting), -7);
  const rows = await selectAllIn<{ projectId: string; dueFor: string }>(
    owing.map((project) => project.id),
    (chunk, from, to) =>
      db
        .from("project_updates")
        .select("projectId, dueFor")
        .in("projectId", chunk)
        .gt("dueFor", since)
        .order("createdAt")
        .range(from, to)
  );
  const deadlines = new Map<string, string[]>();
  for (const row of rows) {
    deadlines.set(row.projectId, [...(deadlines.get(row.projectId) ?? []), row.dueFor]);
  }

  return new Set(
    owing
      .filter((project) =>
        updateOverdue(
          {
            id: project.id,
            leadId: project.leadId,
            firstDueFor: project.firstDueFor ?? firstDueFor(new Date(project.createdAt), reporting),
            updateDeadlines: deadlines.get(project.id) ?? [],
          },
          now,
          reporting
        )
      )
      .map((project) => project.id)
  );
}

// ─── Who may be named on a card ─────────────────────────────────────────────

/**
 * Everyone who can be a lead, a contributor or a named approver: active, and
 * holding `project.view`.
 *
 * The board is kept inside engineering — sales and viewers do not hold that
 * permission — and that has to hold for notifications as well as for the
 * page. Naming someone on a card emails them about it, so the routes refuse
 * anyone not on this list rather than send a person the name of a project
 * they are not allowed to open.
 *
 * Pass another permission to ask a narrower question: a reminder cover must
 * hold `project.edit`, because they keep the cards current.
 */
export async function eligiblePeople(
  db: ScopedDb,
  permission: string = PERMISSIONS.PROJECT_VIEW
): Promise<Person[]> {
  const [users, roles] = await Promise.all([
    db.from("tenant_users").select("id, fullName, roleId").eq("isActive", true),
    db.from("roles").select("id, permissions"),
  ]);
  if (users.error) throw new Error(`Could not list the workspace's people: ${users.error.message}`);
  if (roles.error) throw new Error(`Could not list the workspace's roles: ${roles.error.message}`);

  const canSee = new Set<string>();
  for (const role of (roles.data ?? []) as Array<{ id: string; permissions: unknown }>) {
    const held = Array.isArray(role.permissions) ? (role.permissions as string[]) : [];
    if (hasPermission(held, permission)) canSee.add(role.id);
  }

  return ((users.data ?? []) as Array<{ id: string; fullName: string | null; roleId: string }>)
    .filter((user) => canSee.has(user.roleId))
    .map((user) => ({ id: user.id, fullName: user.fullName ?? null }))
    .sort((a, b) => (a.fullName ?? "").localeCompare(b.fullName ?? ""));
}

/** 400 unless every id is someone `eligiblePeople` returns. */
export async function assertEligible(
  db: ScopedDb,
  ids: readonly string[],
  who: string
): Promise<void> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return;
  const eligible = new Set((await eligiblePeople(db)).map((person) => person.id));
  const refused = wanted.filter((id) => !eligible.has(id));
  if (refused.length > 0) {
    throw badRequest(
      `${who} must be an active member of this workspace who can see the project board.`,
      { notEligible: refused }
    );
  }
}

// ─── The three changes that carry history ───────────────────────────────────

export async function updateProject(
  db: ScopedDb,
  project: ProjectRow,
  values: Record<string, unknown>
): Promise<ProjectRow> {
  const { data, error } = await db
    .from("projects")
    .update({ ...values, updatedAt: new Date().toISOString() })
    .eq("id", project.id)
    .select(PROJECT_COLUMNS)
    .single();
  if (error) throw new Error(`Could not update ${project.name}: ${error.message}`);
  return data as ProjectRow;
}

async function recordChange(
  db: ScopedDb,
  actor: TenantUser,
  project: ProjectRow,
  change: {
    kind: ProjectChangeKind;
    fromValue: string | null;
    toValue: string | null;
    reason?: string | null;
    approvedById?: string | null;
  }
): Promise<void> {
  const { error } = await db.from("project_changes").insert({
    id: newId(),
    projectId: project.id,
    kind: change.kind,
    fromValue: change.fromValue,
    toValue: change.toValue,
    reason: change.reason ?? null,
    approvedById: change.approvedById ?? null,
    changedById: actor.id,
    createdAt: new Date().toISOString(),
  });
  // Logged, not thrown: the card has already changed, and a lost history row
  // must not read to the person as a failed save they should repeat — the
  // second attempt would find nothing to change and record nothing either.
  // The audit row written next is the second record of the same change.
  if (error) {
    log.error(`project ${change.kind} history insert failed`, error, {
      tenantId: db.tenantId,
      userId: actor.id,
      route: "project-store.recordChange",
      projectId: project.id,
    });
  }
}

/** Tell the people who asked to hear the same day. Never fails the change. */
async function alertOwners(
  db: ScopedDb,
  actor: TenantUser,
  project: ProjectRow,
  title: string,
  message: string
): Promise<void> {
  const send = async () => {
    const { alertUserIds } = await loadSettings(db);
    if (alertUserIds.length === 0) return;
    await notify({
      tenantId: db.tenantId,
      userIds: alertUserIds,
      title,
      message,
      type: "project",
      link: projectLink(project.id),
      refId: project.id,
      actorId: actor.id,
    });
  };
  await sideEffect(send(), `project alert for ${project.id}`);
}

/**
 * Move a card's target date.
 *
 * Until the card has its first weekly update, this is a correction: the
 * baseline moves with it, no reason is asked for and nobody is alerted. A
 * typo at creation would otherwise show "was …" on the card for good, and the
 * week a board is first filled in would alert the owner once per fix.
 *
 * From the first update on, the baseline is fixed, the change needs its one
 * line, and a later date is a slip that the alert list hears about now rather
 * than on Friday.
 */
export async function changeTargetDate(
  db: ScopedDb,
  actor: TenantUser,
  project: ProjectRow,
  toDate: string,
  reason: string | null | undefined
): Promise<ProjectRow> {
  if (toDate === project.targetDate) return project;

  const correcting = project.lastUpdateAt === null;
  const line = (reason ?? "").trim();
  if (!correcting) {
    if (!line) {
      throw badRequest("Changing the target date needs a one-line reason.", { field: "reason" });
    }
    if (line.length > DATE_REASON_MAX) {
      throw badRequest(`Keep the reason to one line (${DATE_REASON_MAX} characters at most).`, {
        field: "reason",
      });
    }
  }

  const updated = await updateProject(
    db,
    project,
    correcting ? { targetDate: toDate, baselineTargetDate: toDate } : { targetDate: toDate }
  );

  if (!correcting) {
    await recordChange(db, actor, project, {
      kind: "TARGET_DATE",
      fromValue: project.targetDate,
      toValue: toDate,
      reason: line,
    });
  }

  await logAudit({
    tenantId: db.tenantId,
    userId: actor.id,
    action: correcting ? "project.date_correct" : "project.date_change",
    entityType: "project",
    entityId: project.id,
    details: {
      name: project.name,
      from: project.targetDate,
      to: toDate,
      reason: correcting ? null : line,
    },
  });

  if (!correcting && toDate > project.targetDate) {
    await alertOwners(
      db,
      actor,
      updated,
      `${project.name}: target date moved to ${toDate}`,
      `${nameOf(actor)} moved the target date from ${project.targetDate} to ${toDate}. "${line}"`
    );
  }

  return updated;
}

/** Set how a card is doing. Blocked is told to the alert list the same day. */
export async function setHealth(
  db: ScopedDb,
  actor: TenantUser,
  project: ProjectRow,
  health: ProjectHealth
): Promise<ProjectRow> {
  if (health === project.health) return project;

  const updated = await updateProject(db, project, { health });
  await recordChange(db, actor, project, {
    kind: "HEALTH",
    fromValue: project.health,
    toValue: health,
  });
  await logAudit({
    tenantId: db.tenantId,
    userId: actor.id,
    action: "project.health_change",
    entityType: "project",
    entityId: project.id,
    details: { name: project.name, from: project.health, to: health },
  });

  if (health === "BLOCKED") {
    await alertOwners(
      db,
      actor,
      updated,
      `${project.name} is blocked`,
      `${nameOf(actor)} set ${project.name} to Blocked.`
    );
  }

  return updated;
}

/**
 * Move a card to another stage, recording who is said to have approved it.
 *
 * The approval is recorded, not enforced — and the named approver is told,
 * unless they made the move themselves. A record that says "approved by"
 * someone who never saw it is worse than no record; telling them is what
 * makes it one that can be trusted.
 *
 * Whether a move must name an approver at all is up to the type of the
 * stage being entered (1.11): a product's stage gates want one, a manual's
 * "Draft to Review" does not. The stage may belong to another type than the
 * one the project is leaving. That is how a project changes type, and it is
 * the same one row of history.
 */
export async function changeStage(
  db: ScopedDb,
  actor: TenantUser,
  project: ProjectRow,
  stageId: string,
  approvedById: string | null
): Promise<ProjectRow> {
  if (stageId === project.stageId) throw badRequest("The project is already in that stage.");

  const { data, error } = await db
    .from("project_stages")
    .select("id, name, isDone, archivedAt, projectTypeId")
    .in("id", [project.stageId, stageId]);
  if (error) throw new Error(`Could not load the board's stages: ${error.message}`);
  const stages = (data ?? []) as Array<{
    id: string;
    name: string;
    isDone: boolean;
    archivedAt: string | null;
    projectTypeId: string | null;
  }>;
  const from = stages.find((stage) => stage.id === project.stageId);
  const to = stages.find((stage) => stage.id === stageId);
  if (!to || to.archivedAt) {
    throw badRequest("That stage does not exist, or has been archived.", { field: "stageId" });
  }

  if (!approvedById && (await needsApprover(db, to.projectTypeId))) {
    throw badRequest("Say who approved this move.", { field: "approvedById" });
  }
  if (approvedById) await assertEligible(db, [approvedById], "The approver");

  // A card coming back out of a done stage starts reporting again, with the
  // same grace a new card gets.
  const reopened = from?.isDone === true && !to.isDone;
  const updated = await updateProject(
    db,
    project,
    reopened ? { stageId, firstDueFor: await restartReporting(db) } : { stageId }
  );

  await recordChange(db, actor, project, {
    kind: "STAGE",
    fromValue: project.stageId,
    toValue: stageId,
    approvedById,
  });
  await logAudit({
    tenantId: db.tenantId,
    userId: actor.id,
    action: "project.stage_change",
    entityType: "project",
    entityId: project.id,
    details: {
      name: project.name,
      from: from?.name ?? project.stageId,
      to: to.name,
      approvedById,
    },
  });

  if (approvedById) {
    await sideEffect(
      notify({
        tenantId: db.tenantId,
        userIds: [approvedById],
        title: `${project.name} moved to ${to.name}`,
        message:
          `${nameOf(actor)} recorded you as approving the move of ${project.name}` +
          `${from ? ` from ${from.name}` : ""} to ${to.name}. ` +
          `If you did not approve it, say so on the card.`,
        type: "project",
        link: projectLink(project.id),
        refId: project.id,
        actorId: actor.id,
      }),
      `notify the approver of a stage change on ${project.id}`
    );
  }

  return updated;
}

/**
 * Must a move into a stage of this type name who approved it?
 *
 * Yes when the type says so, and yes when it cannot be told: a stage with no
 * type is one the app before migration 068 added, and every move needed an
 * approver then.
 */
async function needsApprover(db: ScopedDb, typeId: string | null): Promise<boolean> {
  if (!typeId) return true;
  const { data, error } = await db
    .from("project_types")
    .select("id, stageApproval")
    .eq("id", typeId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the project type: ${error.message}`);
  return data?.stageApproval !== false;
}

// ─── Product lines, project types and stages ────────────────────────────────
//
// The board's three editable lists. They behave the same way — named,
// ordered, coloured, archived rather than deleted — so they share these
// functions, and each list's routes stay a declaration of who may call them.
//
// Two of them are related: a stage belongs to one project type, so a stage's
// name and its place in the order are both within its type.

export type BoardList = "product_lines" | "project_stages" | "project_types";

const LISTS = {
  product_lines: {
    noun: "product line",
    columns: "id, name, tone, sortOrder, archivedAt",
    usedBy: "productLineId",
    entityType: "product_line",
    action: "projectline",
  },
  project_stages: {
    noun: "stage",
    columns: "id, name, exitCriteria, tone, sortOrder, isDone, projectTypeId, archivedAt",
    usedBy: "stageId",
    entityType: "project_stage",
    action: "projectstage",
  },
  project_types: {
    noun: "project type",
    columns: "id, name, tone, sortOrder, stageApproval, archivedAt",
    // A project points at a stage, never at a type: see `archiveItem`.
    usedBy: null,
    entityType: "project_type",
    action: "projecttype",
  },
} as const;

export interface BoardListItem {
  id: string;
  name: string;
  tone: string;
  sortOrder: number;
  archivedAt: string | null;
  /** Stages only. */
  exitCriteria?: string | null;
  /** Stages only: cards here need no weekly update. */
  isDone?: boolean;
  /**
   * Stages only: the type this stage belongs to. Null only for a stage the
   * app before migration 068 added, until `loadBoardLists` gives it a home.
   */
  projectTypeId?: string | null;
  /** Types only: must a stage move in this type name who approved it? */
  stageApproval?: boolean;
}

/** What a new or edited row may carry, across the three lists. */
interface ListItemInput {
  name?: string;
  tone?: string | null;
  sortOrder?: number;
  exitCriteria?: string | null;
  isDone?: boolean;
  projectTypeId?: string;
  stageApproval?: boolean;
}

export async function listItems(
  db: ScopedDb,
  table: BoardList,
  includeArchived = false
): Promise<BoardListItem[]> {
  const base = db.from(table).select(LISTS[table].columns);
  const { data, error } = await (includeArchived ? base : base.is("archivedAt", null)).order(
    "sortOrder"
  );
  if (error) throw new Error(`Could not load the ${LISTS[table].noun}s: ${error.message}`);
  return ((data ?? []) as BoardListItem[]).sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)
  );
}

/**
 * Everything the board is built from, in one go: its product lines, its
 * project types and their stages.
 *
 * Both pages that draw the board's lists load them here, and this is where
 * a stage with no type is given one. Such a stage can only come from the app
 * that was deployed before migration 068, which adds a stage and seeds a new
 * workspace's five without knowing types exist. Rather than have every
 * reader cope with a stage that belongs nowhere, the first page load after
 * the newer app arrives puts them in the workspace's first type, creating
 * that type if the workspace has none. In a workspace with nothing to
 * repair this costs nothing: the stages were being loaded anyway.
 *
 * Delete the repair when `projectTypeId` is made NOT NULL.
 */
export async function loadBoardLists(
  db: ScopedDb,
  includeArchived = false
): Promise<{ lines: BoardListItem[]; types: BoardListItem[]; stages: BoardListItem[] }> {
  const [lines, types, stages] = await Promise.all([
    listItems(db, "product_lines"),
    listItems(db, "project_types", includeArchived),
    listItems(db, "project_stages", includeArchived),
  ]);
  if (stages.every((stage) => stage.projectTypeId)) return { lines, types, stages };

  const home = types.find((type) => !type.archivedAt) ?? (await firstType(db));
  const { error } = await db
    .from("project_stages")
    .update({ projectTypeId: home.id, updatedAt: new Date().toISOString() })
    .is("projectTypeId", null);
  if (error) throw new Error(`Could not give the board's stages a type: ${error.message}`);
  log.warn("stages without a project type were put in the workspace's first type", {
    tenantId: db.tenantId,
    route: "project-store.loadBoardLists",
    typeId: home.id,
    stages: stages.filter((stage) => !stage.projectTypeId).length,
  });

  return {
    lines,
    types: types.some((type) => type.id === home.id) ? types : [...types, home],
    stages: stages.map((stage) =>
      stage.projectTypeId ? stage : { ...stage, projectTypeId: home.id }
    ),
  };
}

/**
 * The workspace's first live type, made now if it has none. Two page loads
 * can get here together; the one that loses the insert reads the winner's.
 */
async function firstType(db: ScopedDb): Promise<BoardListItem> {
  const columns = LISTS.project_types.columns;
  const now = new Date().toISOString();
  const { data, error } = await db
    .from("project_types")
    .insert({
      id: newId(),
      name: DEFAULT_PROJECT_TYPE.name,
      tone: DEFAULT_PROJECT_TYPE.tone,
      stageApproval: DEFAULT_PROJECT_TYPE.stageApproval,
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    })
    .select(columns)
    .single();
  if (!error) return data as BoardListItem;
  if (error.code !== "23505") {
    throw new Error(`Could not create the first project type: ${error.message}`);
  }
  const [existing] = await listItems(db, "project_types");
  if (!existing) throw new Error("Could not create the first project type.");
  return existing;
}

/** 400 unless this line, type or stage exists and is live. */
export async function assertLiveItem(
  db: ScopedDb,
  table: BoardList,
  id: string,
  field: string
): Promise<void> {
  const { data, error } = await db.from(table).select("id, archivedAt").eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not load the ${LISTS[table].noun}: ${error.message}`);
  if (!data || data.archivedAt) {
    throw badRequest(`That ${LISTS[table].noun} does not exist, or has been archived.`, { field });
  }
}

/**
 * Is there already a live row of this name? For a stage the question is
 * asked within its type: two types can each have a "Review".
 */
async function nameTaken(
  db: ScopedDb,
  table: BoardList,
  name: string,
  scope: { exceptId?: string; typeId?: string | null } = {}
): Promise<boolean> {
  let query = db.from(table).select("id").ilike("name", ilikeExact(name)).is("archivedAt", null);
  if (table === "project_stages" && scope.typeId) query = query.eq("projectTypeId", scope.typeId);
  if (scope.exceptId) query = query.neq("id", scope.exceptId);
  const { data, error } = await query.limit(1);
  if (error) throw new Error(`Could not check the name: ${error.message}`);
  return ((data ?? []) as unknown[]).length > 0;
}

/**
 * A colour as it is stored: a named tone as given, a custom colour in lower
 * case. 400 for anything else, so only those two shapes are ever written.
 */
function storedTone(tone: string): string {
  if (isProjectTone(tone)) return tone;
  const custom = customColourOf(tone);
  if (custom) return custom;
  throw badRequest(
    `"${tone}" is not a colour the board can use. Pick one from the list, or give your own as # and six hex digits.`,
    { field: "tone", options: [...PROJECT_TONES] }
  );
}

export async function addItem(
  db: ScopedDb,
  actor: TenantUser,
  table: BoardList,
  values: ListItemInput & { name: string }
): Promise<BoardListItem> {
  const list = LISTS[table];
  const name = values.name.trim();
  const tone =
    values.tone == null
      ? table === "project_types"
        ? "muted"
        : "default"
      : storedTone(values.tone);

  // A stage is added to a type, and is named and ordered within it.
  const typeId = table === "project_stages" ? values.projectTypeId : undefined;
  if (table === "project_stages") {
    if (!typeId) {
      throw badRequest("Say which project type the stage belongs to.", {
        field: "projectTypeId",
      });
    }
    await assertLiveItem(db, "project_types", typeId, "projectTypeId");
  }
  if (await nameTaken(db, table, name, { typeId })) {
    throw conflict(
      typeId
        ? `This project type already has a stage called ${name}.`
        : `There is already a ${list.noun} called ${name}.`
    );
  }

  const live = (await listItems(db, table)).filter(
    (item) => !typeId || item.projectTypeId === typeId
  );
  const now = new Date().toISOString();
  const row: Record<string, unknown> = {
    id: newId(),
    name,
    tone,
    sortOrder: live.reduce((max, item) => Math.max(max, item.sortOrder), -1) + 1,
    createdAt: now,
    updatedAt: now,
  };
  if (table === "project_stages") {
    row.exitCriteria = values.exitCriteria?.trim() || null;
    row.isDone = values.isDone ?? false;
    row.projectTypeId = typeId;
  }
  if (table === "project_types") row.stageApproval = values.stageApproval ?? false;

  const { data, error } = await db.from(table).insert(row).select(list.columns).single();
  if (error) {
    // The partial unique index catches a race the check above cannot.
    if (error.code === "23505") throw conflict(`There is already a ${list.noun} called ${name}.`);
    throw new Error(`Could not add ${name}: ${error.message}`);
  }

  await logAudit({
    tenantId: db.tenantId,
    userId: actor.id,
    action: `${list.action}.add`,
    entityType: list.entityType,
    entityId: data.id,
    details: { name },
  });
  return data as BoardListItem;
}

export async function editItem(
  db: ScopedDb,
  actor: TenantUser,
  table: BoardList,
  id: string,
  changes: Omit<ListItemInput, "tone" | "projectTypeId"> & { tone?: string }
): Promise<BoardListItem> {
  const list = LISTS[table];
  const { data: existing, error: readError } = await db
    .from(table)
    .select(list.columns)
    .eq("id", id)
    .maybeSingle();
  if (readError) throw new Error(`Could not load the ${list.noun}: ${readError.message}`);
  if (!existing || existing.archivedAt) throw notFound(`That ${list.noun} does not exist`);

  const updates: Record<string, unknown> = {};
  if (changes.name !== undefined) {
    const name = changes.name.trim();
    if (name.toLowerCase() !== String(existing.name).toLowerCase()) {
      const typeId = table === "project_stages" ? (existing.projectTypeId as string | null) : null;
      if (await nameTaken(db, table, name, { exceptId: id, typeId })) {
        throw conflict(
          typeId
            ? `This project type already has a stage called ${name}.`
            : `There is already a ${list.noun} called ${name}.`
        );
      }
    }
    updates.name = name;
  }
  if (changes.tone !== undefined) updates.tone = storedTone(changes.tone);
  if (changes.sortOrder !== undefined) updates.sortOrder = changes.sortOrder;
  if (table === "project_stages") {
    if (changes.exitCriteria !== undefined) {
      updates.exitCriteria = changes.exitCriteria?.trim() || null;
    }
    if (changes.isDone !== undefined) updates.isDone = changes.isDone;
  }
  if (table === "project_types" && changes.stageApproval !== undefined) {
    updates.stageApproval = changes.stageApproval;
  }
  if (Object.keys(updates).length === 0) return existing as BoardListItem;

  const { data, error } = await db
    .from(table)
    .update({ ...updates, updatedAt: new Date().toISOString() })
    .eq("id", id)
    .select(list.columns)
    .single();
  if (error) {
    if (error.code === "23505") {
      throw conflict(`There is already a ${list.noun} called ${String(updates.name)}.`);
    }
    throw new Error(`Could not update ${String(existing.name)}: ${error.message}`);
  }

  await logAudit({
    tenantId: db.tenantId,
    userId: actor.id,
    action: `${list.action}.edit`,
    entityType: list.entityType,
    entityId: id,
    details: { name: String(existing.name), changed: Object.keys(updates) },
  });
  return data as BoardListItem;
}

/**
 * Archive a line, a type or a stage. Never a delete: old cards and the audit
 * log still point at it. Refused while live cards are in it, because a card
 * cannot be without a line or a stage, and refused for the last stage and
 * the last type for the same reason.
 *
 * A type's cards are the ones in its stages, and archiving it archives those
 * stages with it: they could not be reached from anywhere, and their names
 * would stay taken.
 */
export async function archiveItem(
  db: ScopedDb,
  actor: TenantUser,
  table: BoardList,
  id: string
): Promise<void> {
  const list = LISTS[table];
  const { data: existing, error: readError } = await db
    .from(table)
    .select("id, name, archivedAt")
    .eq("id", id)
    .maybeSingle();
  if (readError) throw new Error(`Could not load the ${list.noun}: ${readError.message}`);
  if (!existing) throw notFound(`That ${list.noun} does not exist`);
  if (existing.archivedAt) return;

  // The stages whose cards count as "in" this row: a type's own, or nothing
  // to look up for a line or a stage, which a project points at directly.
  let typeStageIds: string[] = [];
  if (table === "project_types") {
    const { data: own, error: stagesError } = await db
      .from("project_stages")
      .select("id")
      .eq("projectTypeId", id);
    if (stagesError) {
      throw new Error(`Could not load the stages of ${existing.name}: ${stagesError.message}`);
    }
    typeStageIds = ((own ?? []) as Array<{ id: string }>).map((stage) => stage.id);
  }

  let inUse = 0;
  if (list.usedBy || typeStageIds.length > 0) {
    const live = db
      .from("projects")
      .select("id", { count: "exact", head: true })
      .is("archivedAt", null);
    const { count, error: countError } = await (list.usedBy
      ? live.eq(list.usedBy, id)
      : live.in("stageId", typeStageIds));
    if (countError) {
      throw new Error(`Could not check what is in ${existing.name}: ${countError.message}`);
    }
    inUse = count ?? 0;
  }
  if (inUse > 0) {
    throw conflict(
      inUse === 1
        ? `1 project is still in ${existing.name}. Move it first.`
        : `${inUse} projects are still in ${existing.name}. Move them first.`,
      { projects: inUse }
    );
  }

  if (table !== "product_lines" && (await listItems(db, table)).length <= 1) {
    throw conflict(
      `A board needs at least one ${list.noun}. Add another before archiving this one.`
    );
  }

  const now = new Date().toISOString();
  const { error } = await db.from(table).update({ archivedAt: now, updatedAt: now }).eq("id", id);
  if (error) throw new Error(`Could not archive ${existing.name}: ${error.message}`);

  if (table === "project_types") {
    const { error: stagesError } = await db
      .from("project_stages")
      .update({ archivedAt: now, updatedAt: now })
      .eq("projectTypeId", id)
      .is("archivedAt", null);
    // The type is gone from the board either way; its stages only keep their
    // names taken. Worth knowing about, not worth telling the person to retry.
    if (stagesError) {
      log.error("stages of an archived project type were not archived", stagesError, {
        tenantId: db.tenantId,
        userId: actor.id,
        route: "project-store.archiveItem",
        typeId: id,
      });
    }
  }

  await logAudit({
    tenantId: db.tenantId,
    userId: actor.id,
    action: `${list.action}.archive`,
    entityType: list.entityType,
    entityId: id,
    details: { name: existing.name },
  });
}
