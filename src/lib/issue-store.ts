/**
 * Issues, on the database side: reading one, the work linked to it, and who
 * is told about it.
 *
 * Server only. What an issue is (its tabs, its states, its limits) is in
 * `issues.ts`, which the browser reads too.
 */

import { v4 as newId } from "uuid";
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  serverError,
  type TenantUser,
} from "@/lib/api-route";
import { logAudit, type AuditValue } from "@/lib/audit";
import { notify, sideEffect } from "@/lib/notifications";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { eligiblePeople, linkableProject } from "@/lib/project-store";
import { projectHref } from "@/lib/projects";
import {
  displayStatus,
  ecoLinkState,
  ISSUE_CUSTOM_FIELDS,
  ISSUE_FIELD_VALUE_MAX,
  formatIssueNumber,
  issueCustomFieldsOf,
  issueHref,
  issueNumberIn,
  projectLinkState,
  type IssueCustomFieldKey,
  type IssueDisplayStatus,
  type LinkState,
} from "@/lib/issues";
import { personName, type Person } from "@/lib/joined-person";
import { issueIsClosed } from "@/lib/status-flows";
import type { RecordRef } from "@/lib/record-refs";
import { loadRecordLookup, recordRefsOf } from "@/lib/record-refs-server";
import { log } from "@/lib/log";
import { createScopedDb, type ScopedDb } from "@/lib/tenant-db";
import { ilikeContains, optionalString, uuid } from "@/lib/validation";
import { issueSearchScore } from "@/lib/search/issue-score";
import { enabledSections, sectionOffMessage } from "@/lib/workspace-sections";

/** The columns an issue is read with, wherever it is read. */
export const ISSUE_COLUMNS =
  "id, number, title, body, status, resolution, severity, customer, " +
  "customField1, customField2, reporterId, ownerId, " +
  "partId, fileId, releaseId, " +
  "createdAt, updatedAt, editedAt, closedAt, " +
  "reporter:tenant_users!issues_reporterId_fkey(fullName), " +
  "owner:tenant_users!issues_ownerId_fkey(fullName)";

/** The columns a reply is read with: the thread, the reply route and the edit route agree. */
export const ISSUE_COMMENT_COLUMNS =
  "id, issueId, body, createdAt, editedAt, authorId, " +
  "author:tenant_users!issue_comments_authorId_fkey(fullName)";

export const ISSUE_FILE_COLUMNS = "id, issueId, fileName, sizeBytes, uploadedById, createdAt";

export interface IssueRow {
  id: string;
  number: number;
  title: string;
  body: string;
  status: string;
  resolution: string | null;
  severity: string | null;
  customer: string | null;
  /** The workspace's own fields (`issueCustomFieldsOf` names them). */
  customField1?: string | null;
  customField2?: string | null;
  reporterId: string | null;
  ownerId: string | null;
  /** What the issue is about. Named for a reader by `aboutFor`. */
  partId?: string | null;
  fileId?: string | null;
  releaseId?: string | null;
  createdAt: string;
  updatedAt: string;
  editedAt: string | null;
  closedAt: string | null;
  reporter?: Person;
  owner?: Person;
}

/** An issue that is still there, or a 404. A withdrawn one is not there. */
export async function loadIssue(db: ScopedDb, issueId: string): Promise<IssueRow> {
  const { data: issue } = await db
    .from("issues")
    .select(ISSUE_COLUMNS)
    .eq("id", issueId)
    .is("deletedAt", null)
    .maybeSingle();
  if (!issue) throw notFound("That issue is not here");
  return issue as IssueRow;
}

// ─── What an issue is about ─────────────────────────────────────────────────

/**
 * The ids a request may send to say what an issue is about. Left out means
 * unchanged; null means it names none.
 */
export const issueAboutFields = {
  partId: uuid.nullable().optional(),
  fileId: uuid.nullable().optional(),
  releaseId: uuid.nullable().optional(),
};

/** The workspace's own fields, as a request sends them. Left out means unchanged. */
export const issueCustomFieldInputs = {
  customField1: optionalString,
  customField2: optionalString,
};

/**
 * The custom field values a request sent, checked for length. A value is
 * accepted whether or not its slot has a label now: the setting shapes the
 * form, it does not refuse data (the customer field works the same way).
 */
export function checkedCustomFields(
  settings: unknown,
  body: Partial<Record<IssueCustomFieldKey, string | null>>
): Partial<Record<IssueCustomFieldKey, string | null>> {
  const labels = new Map(issueCustomFieldsOf(settings).map((field) => [field.key, field.label]));
  const values: Partial<Record<IssueCustomFieldKey, string | null>> = {};
  for (const { key } of ISSUE_CUSTOM_FIELDS) {
    const value = body[key];
    if (value === undefined) continue;
    if (value && value.length > ISSUE_FIELD_VALUE_MAX) {
      throw badRequest(
        `Keep ${labels.get(key) ?? "each field"} under ${ISSUE_FIELD_VALUE_MAX} characters.`,
        { field: key }
      );
    }
    values[key] = value || null;
  }
  return values;
}

/** Those ids as the audit log and the history name them. */
export const ISSUE_ABOUT_NAMES: Record<string, string> = {
  partId: "part",
  fileId: "file",
  releaseId: "release",
};

/**
 * What each of these issues is about, named for this reader: one read per
 * kind for the whole page. A file in a folder the reader cannot open comes
 * back unnamed.
 */
export async function aboutFor(
  db: ScopedDb,
  reader: TenantUser,
  issues: readonly IssueRow[]
): Promise<(issue: IssueRow) => RecordRef[]> {
  const lookup = await loadRecordLookup(db, reader, issues);
  return (issue) => recordRefsOf(issue, lookup);
}

// ─── Linked work ────────────────────────────────────────────────────────────

export interface IssueLink {
  id: string;
  issueId: string;
  kind: "eco" | "project";
  targetId: string;
  state: LinkState;
  /**
   * "ECO-0012: Longer screw", or a project's name. Null for a project when
   * the reader cannot see the board: the link still counts, unnamed.
   */
  label: string | null;
  href: string | null;
  createdAt: string;
}

interface LinkRow {
  id: string;
  issueId: string;
  ecoId: string | null;
  projectId: string | null;
  createdAt: string;
}

/**
 * The work linked to these issues, each with where it stands.
 *
 * A project's state is read for everyone, because "In progress" is true
 * whoever is looking. Its name and address are only sent to a reader who
 * holds `project.view`, the boundary the board keeps and the Updates feed
 * already honours. ECOs are open to every session, so they are always named.
 */
export async function linksOf(
  db: ScopedDb,
  permissions: readonly string[],
  issueIds: readonly string[]
): Promise<Map<string, IssueLink[]>> {
  const byIssue = new Map<string, IssueLink[]>();
  if (issueIds.length === 0) return byIssue;

  const rows = await selectAllIn<LinkRow>(issueIds, (chunk, from, to) =>
    db
      .from("issue_links")
      .select("id, issueId, ecoId, projectId, createdAt")
      .in("issueId", chunk)
      .order("createdAt")
      .range(from, to)
  );
  if (rows.length === 0) return byIssue;

  const ids = (key: "ecoId" | "projectId") => [
    ...new Set(rows.map((row) => row[key]).filter((id): id is string => !!id)),
  ];

  const [ecos, projects] = await Promise.all([
    selectAllIn<{
      id: string;
      ecoNumber: string | null;
      title: string | null;
      status: string;
      deletedAt: string | null;
    }>(ids("ecoId"), (chunk, from, to) =>
      db
        .from("ecos")
        .select("id, ecoNumber, title, status, deletedAt")
        .in("id", chunk)
        .order("id")
        .range(from, to)
    ),
    selectAllIn<{ id: string; name: string; archivedAt: string | null; stageId: string | null }>(
      ids("projectId"),
      (chunk, from, to) =>
        db
          .from("projects")
          .select("id, name, archivedAt, stageId")
          .in("id", chunk)
          .order("id")
          .range(from, to)
    ),
  ]);
  const stageIds = [...new Set(projects.map((p) => p.stageId).filter((id): id is string => !!id))];
  const stages = await selectAllIn<{ id: string; isDone: boolean }>(stageIds, (chunk, from, to) =>
    db.from("project_stages").select("id, isDone").in("id", chunk).order("id").range(from, to)
  );

  const ecoById = new Map(ecos.map((eco) => [eco.id, eco]));
  const projectById = new Map(projects.map((project) => [project.id, project]));
  const doneStages = new Set(stages.filter((stage) => stage.isDone).map((stage) => stage.id));
  const seesProjects = hasPermission([...permissions], PERMISSIONS.PROJECT_VIEW);

  for (const row of rows) {
    let link: IssueLink;
    if (row.ecoId) {
      const eco = ecoById.get(row.ecoId);
      link = {
        id: row.id,
        issueId: row.issueId,
        kind: "eco",
        targetId: row.ecoId,
        // An ECO that is gone altogether is work that will not happen.
        state: eco ? ecoLinkState(eco) : "stopped",
        label: eco ? [eco.ecoNumber, eco.title].filter(Boolean).join(": ") : null,
        href: eco && !eco.deletedAt ? `/ecos/${eco.id}` : null,
        createdAt: row.createdAt,
      };
    } else if (row.projectId) {
      const project = projectById.get(row.projectId);
      link = {
        id: row.id,
        issueId: row.issueId,
        kind: "project",
        targetId: row.projectId,
        state: project
          ? projectLinkState({
              archivedAt: project.archivedAt,
              stageIsDone: !!project.stageId && doneStages.has(project.stageId),
            })
          : "stopped",
        label: project && seesProjects ? project.name : null,
        href: project && seesProjects ? projectHref(project.id) : null,
        createdAt: row.createdAt,
      };
    } else {
      continue;
    }
    byIssue.set(row.issueId, [...(byIssue.get(row.issueId) ?? []), link]);
  }
  return byIssue;
}

/** What an issue reads as, given the work linked to it. */
export function displayOf(issue: { status: string }, links: readonly IssueLink[] = []) {
  return displayStatus(
    issue.status,
    links.map((link) => link.state)
  ) satisfies IssueDisplayStatus;
}

// ─── People ─────────────────────────────────────────────────────────────────

/** Everyone active who holds `issue.manage`: who a new issue is for, and who may own one. */
export async function issueManagers(db: ScopedDb) {
  return eligiblePeople(db, PERMISSIONS.ISSUE_MANAGE);
}

/** 400 unless this person is active and holds `issue.manage`. */
export async function assertCanOwn(db: ScopedDb, ownerId: string): Promise<void> {
  const managers = await issueManagers(db);
  if (!managers.some((person) => person.id === ownerId)) {
    throw badRequest(
      "An issue's owner must be an active member of this workspace who can manage issues.",
      { field: "ownerId" }
    );
  }
}

/**
 * Who hears about something that needs the engineering side to act: the
 * owner, when there is one who is still active and can still manage issues;
 * otherwise everyone who can. So it always reaches someone.
 */
export async function ownerOrManagers(
  db: ScopedDb,
  issue: { ownerId: string | null }
): Promise<{ ids: string[]; ownerStands: boolean }> {
  const managers = await issueManagers(db);
  const ownerStands = !!issue.ownerId && managers.some((person) => person.id === issue.ownerId);
  return {
    ids: ownerStands ? [issue.ownerId as string] : managers.map((person) => person.id),
    ownerStands,
  };
}

// ─── Numbering ──────────────────────────────────────────────────────────────

/**
 * The highest issue number this workspace has ever issued, withdrawn issues
 * included: a number that has been quoted to a customer is not handed out
 * again.
 */
export async function highestIssueNumber(db: ScopedDb): Promise<number> {
  // Paged and compared here, the way ECO numbers are: correct however many
  // issues there are, and one request for the first thousand.
  const rows = await selectAll<{ number: number | null }>((from, to) =>
    db.from("issues").select("number").order("id").range(from, to)
  );
  let highest = 0;
  for (const row of rows) highest = Math.max(highest, Number(row.number) || 0);
  return highest;
}

/**
 * Is this the unique index on (tenantId, number), and not the one on the
 * idempotency key? Both are 23505, and only this one means "take the next
 * number". Read from the index name and the column list, never from the key
 * values: those include the client's key, which could be any text.
 */
export function isIssueNumberCollision(error: {
  code?: string;
  message?: string;
  details?: string;
}): boolean {
  if (error.code !== "23505") return false;
  const constraint = /unique constraint "([^"]+)"/.exec(error.message ?? "")?.[1] ?? "";
  const columns = /^Key \(([^)]*)\)=/.exec(error.details ?? "")?.[1] ?? "";
  return constraint.includes("number") || /(^|[\s,"])number/.test(columns);
}

// ─── Telling people ─────────────────────────────────────────────────────────

/** A notification about one issue, to these people. Never fails the request. */
export async function tellAboutIssue(
  actor: TenantUser,
  issue: { id: string; number: number },
  userIds: readonly (string | null | undefined)[],
  title: string,
  message: string
): Promise<void> {
  const ids = [...new Set(userIds.filter((id): id is string => !!id))];
  if (ids.length === 0) return;
  // notify() leaves out the actor and anyone deactivated.
  await sideEffect(
    notify({
      tenantId: actor.tenantId,
      userIds: ids,
      title,
      message,
      type: "issue",
      link: issueHref(issue.id),
      refId: issue.id,
      actorId: actor.id,
    }),
    `notify about ${formatIssueNumber(issue.number)}`
  );
}

// ─── Taking an issue on ─────────────────────────────────────────────────────

/**
 * Make someone the owner of an open issue, which acknowledges it, and tell
 * the reporter somebody has it. Acknowledging from the status route, naming
 * an owner in triage and linking work to an unowned issue all come here, so
 * the reporter hears the same thing whichever way it happened.
 *
 * The caller has checked the permission and that the issue is not closed.
 */
export async function takeOn(
  db: ScopedDb,
  actor: TenantUser,
  issue: IssueRow,
  ownerId: string
): Promise<IssueRow> {
  if (ownerId !== actor.id) await assertCanOwn(db, ownerId);
  const wasOpen = issue.status === "OPEN";
  const previousOwner = issue.ownerId;

  const now = new Date().toISOString();
  const { data, error } = await db
    .from("issues")
    .update({ ownerId, status: "ACKNOWLEDGED", updatedAt: now })
    .eq("id", issue.id)
    .select(ISSUE_COLUMNS)
    .single();
  if (error) throw new Error(`Could not set the issue's owner: ${error.message}`);
  const updated = data as IssueRow;

  const label = formatIssueNumber(issue.number);
  const ownerName = personName(updated.owner) ?? "Someone";
  if (wasOpen) {
    await tellAboutIssue(
      actor,
      issue,
      [issue.reporterId],
      `${label} has been picked up`,
      `${ownerName} has your issue: ${issue.title.slice(0, 120)}`
    );
  }
  if (ownerId !== actor.id && ownerId !== previousOwner) {
    await tellAboutIssue(
      actor,
      issue,
      [ownerId],
      `${label} is yours`,
      `${actor.fullName ?? "Someone"} made you the owner of: ${issue.title.slice(0, 120)}`
    );
  }

  await logAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: wasOpen ? "issue.acknowledge" : "issue.triage",
    entityType: "issue",
    entityId: issue.id,
    details: { number: issue.number, title: issue.title, ownerId },
  });

  return updated;
}

// ─── Linking work ───────────────────────────────────────────────────────────

/**
 * The issue work is about to be linked to, or the reason it may not be: the
 * Issues section is off, the caller cannot manage issues, the issue is not
 * here, or it is closed.
 *
 * Checked here and not only on a route, because the project and ECO create
 * routes link too, and they sit under other prefixes where the section gate
 * in `withTenant` does not reach. They call this BEFORE creating anything, so
 * a refusal leaves no project or ECO behind.
 */
export async function issueOpenForLinking(
  db: ScopedDb,
  actor: TenantUser,
  permissions: readonly string[],
  issueId: string
): Promise<IssueRow> {
  if (!enabledSections(actor.tenant?.settings).issues) throw notFound(sectionOffMessage("issues"));
  if (!hasPermission([...permissions], PERMISSIONS.ISSUE_MANAGE)) {
    throw forbidden("Linking work to an issue needs the right to manage issues.");
  }
  const issue = await loadIssue(db, issueId);
  if (issueIsClosed(issue.status)) {
    throw conflict("This issue is closed. Reopen it before linking work to it.");
  }
  return issue;
}

/**
 * Link an ECO or a project to an issue as the work that answers it.
 *
 * The one place a link is written: the links route, and the project and ECO
 * create routes when they are handed an `issueId`.
 *
 * An issue nobody owns becomes the linker's: whoever points it at the work is
 * taking it on.
 *
 * `duplicateIsFine` is for a retried create: the first attempt made the
 * record and the link, and the retry finding the link there is not an error.
 */
export async function linkWorkToIssue(
  db: ScopedDb,
  actor: TenantUser,
  permissions: readonly string[],
  issueId: string,
  target: { ecoId: string } | { projectId: string },
  options: { duplicateIsFine?: boolean } = {}
): Promise<{ issue: IssueRow; linkId: string | null }> {
  const sections = enabledSections(actor.tenant?.settings);
  let issue = await issueOpenForLinking(db, actor, permissions, issueId);

  let details: Record<string, AuditValue>;
  let values: { ecoId: string } | { projectId: string };
  if ("ecoId" in target) {
    const { data: eco } = await db
      .from("ecos")
      .select("id, ecoNumber")
      .eq("id", target.ecoId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!eco) throw badRequest("That ECO does not exist.", { field: "ecoId" });
    values = { ecoId: eco.id };
    details = { ecoId: eco.id, ecoNumber: eco.ecoNumber ?? null };
  } else {
    if (!sections.projects) throw badRequest(sectionOffMessage("projects"), { field: "projectId" });
    // 403 without `project.view`, 400 for a project that is not in this workspace.
    const project = await linkableProject(db, actor, [...permissions], target.projectId);
    values = { projectId: project.id };
    // The id and not the name: an issue's history is open to every member,
    // and a project's name is not.
    details = { projectId: project.id };
  }

  const linkId = newId();
  const { error } = await db.from("issue_links").insert({
    id: linkId,
    issueId: issue.id,
    ...values,
    linkedById: actor.id,
    createdAt: new Date().toISOString(),
  });
  if (error) {
    if (error.code === "23505") {
      if (options.duplicateIsFine) return { issue, linkId: null };
      throw conflict("That is already linked to this issue.");
    }
    throw new Error(`Could not link the work: ${error.message}`);
  }

  await logAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: "issue.link",
    entityType: "issue",
    entityId: issue.id,
    details: { number: issue.number, title: issue.title, ...details },
  });

  if (!issue.ownerId) issue = await takeOn(db, actor, issue, actor.id);
  return { issue, linkId };
}

/**
 * Link a record that was just created from an issue, for the project and ECO
 * create routes.
 *
 * By now the record exists, so a failure here must not read as "nothing
 * happened": the person is told what was made and what to do about the link.
 * `created` is how they know the record: "ECO-0123", or the project's name.
 */
export async function linkNewWorkToIssue(
  db: ScopedDb,
  actor: TenantUser,
  permissions: readonly string[],
  issue: { id: string; number: number },
  target: { ecoId: string } | { projectId: string },
  created: string
): Promise<void> {
  try {
    await linkWorkToIssue(db, actor, permissions, issue.id, target, { duplicateIsFine: true });
  } catch (err) {
    throw serverError(
      `${created} was created, but could not be linked to ${formatIssueNumber(issue.number)}. ` +
        "Link it from the issue.",
      err
    );
  }
}

/**
 * The issues an ECO or a project answers: what its own page shows, so an
 * engineer can see the work came from a customer. Withdrawn issues are left
 * out. Bounded: a record answering more than this many issues shows the
 * first of them.
 */
const REVERSE_LIMIT = 100;

export async function issuesAnsweredBy(
  db: ScopedDb,
  target: { ecoId: string } | { projectId: string }
): Promise<IssueRow[]> {
  const [column, id] =
    "ecoId" in target ? ["ecoId", target.ecoId] : ["projectId", target.projectId];
  const { data: links, error } = await db
    .from("issue_links")
    .select("issueId")
    .eq(column, id)
    .order("createdAt")
    .limit(REVERSE_LIMIT);
  if (error) throw new Error(`Could not read the linked issues: ${error.message}`);
  const ids = [...new Set(((links ?? []) as { issueId: string }[]).map((link) => link.issueId))];

  const issues = await selectAllIn<IssueRow>(ids, (chunk, from, to) =>
    db
      .from("issues")
      .select(ISSUE_COLUMNS)
      .in("id", chunk)
      .is("deletedAt", null)
      .order("number")
      .range(from, to)
  );
  return issues.sort((a, b) => a.number - b.number);
}

/** How many issues each project answers, for the whole board in one read. */
export async function issueCountsByProject(db: ScopedDb): Promise<Record<string, number>> {
  const links = await selectAll<{ issueId: string; projectId: string }>((from, to) =>
    db
      .from("issue_links")
      .select("issueId, projectId")
      .not("projectId", "is", null)
      .order("id")
      .range(from, to)
  );
  const issueIds = [...new Set(links.map((link) => link.issueId))];
  const live = await selectAllIn<{ id: string }>(issueIds, (chunk, from, to) =>
    db.from("issues").select("id").in("id", chunk).is("deletedAt", null).order("id").range(from, to)
  );
  const there = new Set(live.map((issue) => issue.id));

  const counts: Record<string, number> = {};
  for (const link of links) {
    if (there.has(link.issueId)) counts[link.projectId] = (counts[link.projectId] ?? 0) + 1;
  }
  return counts;
}

// ─── When linked work finishes or stops ─────────────────────────────────────

/**
 * Linked work has finished, or will not happen as it stands: tell whoever
 * owns each open issue it answers.
 *
 * Linking never closes an issue and neither does the work finishing: one
 * project can finish while the complaint behind it is still not solved. So
 * the owner is asked, and decides. And when the work stops, they are told the
 * issue has nothing behind it, which is the case a stored "In progress"
 * would have hidden for good.
 *
 * It always reaches someone: the owner when there is one who is still active
 * and can still manage issues, otherwise everyone who can. The person who
 * made the change is not told about their own action.
 *
 * Called from routes outside `/api/issues` (ECOs, approvals, projects), where
 * the section gate does not reach, so it reads the switch itself; and from
 * work that has already succeeded, so it never throws.
 *
 * `what` is the sentence the notice opens with: "ECO-0012 is implemented".
 * For a project it must not name the project: whoever manages issues may not
 * be able to see the board.
 */
export async function tellIssueOwners(input: {
  tenantId: string;
  actorId?: string | null;
  target: { ecoId: string } | { projectId: string };
  outcome: "finished" | "stopped";
  what: string;
}): Promise<void> {
  try {
    const db = createScopedDb(input.tenantId);
    const { data: tenant } = await db.from("tenants").select("settings").maybeSingle();
    if (!enabledSections(tenant?.settings).issues) return;

    const open = (await issuesAnsweredBy(db, input.target)).filter(
      (issue) => !issueIsClosed(issue.status)
    );
    if (open.length === 0) return;

    const targetId = "ecoId" in input.target ? input.target.ecoId : input.target.projectId;
    const [managers, links] = await Promise.all([
      issueManagers(db),
      // No permissions: only where each link stands is read, never its name.
      linksOf(
        db,
        [],
        open.map((issue) => issue.id)
      ),
    ]);

    for (const issue of open) {
      const label = formatIssueNumber(issue.number);
      const ownerStands = !!issue.ownerId && managers.some((person) => person.id === issue.ownerId);
      const userIds = ownerStands ? [issue.ownerId as string] : managers.map((person) => person.id);
      // Other work on the same issue that is still going changes what to say:
      // it is not done, and it is not left with nothing.
      const otherWorkLive = (links.get(issue.id) ?? []).some(
        (link) => link.targetId !== targetId && link.state === "live"
      );

      const title = otherWorkLive
        ? `${input.what}: ${label}`
        : input.outcome === "finished"
          ? `${input.what}. Resolve ${label}?`
          : `${input.what}. ${label} has no work behind it`;
      const message = otherWorkLive
        ? `${issue.title}. Other work linked to this issue is still going.`
        : input.outcome === "finished"
          ? `${issue.title}. Resolve it if the problem is solved, or leave it open if it is not.`
          : `${issue.title}. Link the work that will answer it, or close it and say why.`;

      await notify({
        tenantId: input.tenantId,
        userIds,
        title,
        message,
        type: "issue",
        link: issueHref(issue.id),
        refId: issue.id,
        actorId: input.actorId ?? undefined,
      });
    }
  } catch (err) {
    log.error("Could not tell issue owners that linked work changed", err, {
      tenantId: input.tenantId,
      ...input.target,
      outcome: input.outcome,
    });
  }
}

/**
 * A project moved stage. Its issues' owners are told when it has just reached
 * a finished stage, and not when it moves between two unfinished ones or out
 * of a finished one.
 */
export async function tellIssueOwnersOfStageMove(input: {
  tenantId: string;
  actorId?: string | null;
  projectId: string;
  fromStageId: string | null;
  toStageId: string;
}): Promise<void> {
  try {
    const db = createScopedDb(input.tenantId);
    const ids = [input.fromStageId, input.toStageId].filter((id): id is string => !!id);
    const { data } = await db.from("project_stages").select("id, isDone").in("id", ids).limit(2);
    const stages = (data ?? []) as { id: string; isDone: boolean }[];
    const done = (id: string | null) => !!id && !!stages.find((stage) => stage.id === id)?.isDone;
    if (!done(input.toStageId) || done(input.fromStageId)) return;
  } catch (err) {
    log.error("Could not read a project's stages to tell issue owners", err, {
      tenantId: input.tenantId,
      projectId: input.projectId,
    });
    return;
  }
  await tellIssueOwners({
    tenantId: input.tenantId,
    actorId: input.actorId,
    target: { projectId: input.projectId },
    outcome: "finished",
    what: "The linked project is finished",
  });
}

/**
 * An approval decision was a rejection. If the request it settled was an
 * ECO's, and the ECO now stands rejected, its issues' owners are told.
 *
 * The decision route knows the decision and not the ECO, so the ECO is found
 * from it, through the request, which is read through the scoped client: a
 * decision id from another workspace finds no request and nothing is sent.
 */
export async function tellIssueOwnersOfRejection(input: {
  tenantId: string;
  actorId?: string | null;
  decisionId: string;
}): Promise<void> {
  let eco: { id: string; ecoNumber: string | null } | null = null;
  try {
    const db = createScopedDb(input.tenantId);
    // lint-conventions-allow: child-table-direct-query — only the request id
    // is taken from this row, and the request is then read through the scoped
    // client, so another tenant's decision leads nowhere.
    const { data: decision } = await db
      .from("approval_decisions")
      .select("requestId")
      .eq("id", input.decisionId)
      .maybeSingle();
    if (!decision?.requestId) return;

    const { data: request } = await db
      .from("approval_requests")
      .select("entityType, entityId")
      .eq("id", decision.requestId)
      .maybeSingle();
    if (!request || request.entityType !== "eco") return;

    const { data } = await db
      .from("ecos")
      .select("id, ecoNumber, status")
      .eq("id", request.entityId)
      .is("deletedAt", null)
      .maybeSingle();
    // Only an ECO the rejection actually landed on. One that had moved on
    // keeps its status, and its issues keep their work.
    if (!data || data.status !== "REJECTED") return;
    eco = { id: data.id, ecoNumber: data.ecoNumber };
  } catch (err) {
    log.error("Could not find the ECO a rejection settled, to tell issue owners", err, {
      tenantId: input.tenantId,
      decisionId: input.decisionId,
    });
    return;
  }
  await tellIssueOwners({
    tenantId: input.tenantId,
    actorId: input.actorId,
    target: { ecoId: eco.id },
    outcome: "stopped",
    what: `${eco.ecoNumber ?? "The linked ECO"} was rejected`,
  });
}

// ─── Attachments ────────────────────────────────────────────────────────────

export interface StoredIssueFile {
  id: string;
  issueId: string;
  storageKey: string;
  fileName: string;
  contentType: string | null;
  uploadedById: string | null;
}

/**
 * An attachment on an issue that is still there, or a 404. A withdrawn issue
 * keeps its files, but nobody is shown it, so nobody is handed what it
 * carried either: the rule Updates keeps for a withdrawn post.
 */
export async function liveIssueAttachment(
  db: ScopedDb,
  attachmentId: string
): Promise<{ file: StoredIssueFile; issue: IssueRow }> {
  // lint-conventions-allow: child-table-direct-query — issue_files is
  // tenant-scoped by the client, so this read cannot cross a tenant.
  const { data: file } = await db
    .from("issue_files")
    .select("id, issueId, storageKey, fileName, contentType, uploadedById")
    .eq("id", attachmentId)
    .maybeSingle();
  if (!file) throw notFound("That attachment is not here");

  const { data: issue } = await db
    .from("issues")
    .select(ISSUE_COLUMNS)
    .eq("id", file.issueId)
    .is("deletedAt", null)
    .maybeSingle();
  if (!issue) throw notFound("That attachment is not here");

  return { file: file as StoredIssueFile, issue: issue as IssueRow };
}

/** 409 for a closed issue: its thread and its files stand as they were closed. */
export function assertOpenForAdditions(issue: { status: string; number: number }): void {
  if (issueIsClosed(issue.status)) {
    throw conflict(`${formatIssueNumber(issue.number)} is closed. Reopen it to add to it.`);
  }
}

// ─── Search ─────────────────────────────────────────────────────────────────

/** What a search reads of each matching issue: what it is scored on, and its row. */
const SEARCH_COLUMNS = "id, number, title, customer, status, customField1, customField2, createdAt";

type SearchedIssue = Pick<
  IssueRow,
  "id" | "number" | "title" | "customer" | "status" | "customField1" | "customField2" | "createdAt"
>;

/** An issue as global search returns it: enough for a row, and why it matched. */
export interface IssueSearchRow {
  id: string;
  number: number;
  title: string;
  customer: string | null;
  status: string;
  display: IssueDisplayStatus;
  createdAt: string;
  /** The issue field the term matched in, named, so the row can say so. */
  matchedField: { label: string; value: string } | null;
  searchScore: number;
}

/**
 * The issues that best match `term`, for the palette and the search page,
 * scored by `issueSearchScore` (lib/search/issue-score.ts explains what counts
 * and how much). Every word has to be in the number, title, customer or a
 * named issue field. Every such issue is read and scored before the best
 * `limit` are kept: cutting first and ranking after is what once hid the
 * best match (docs/decisions/search.md). A workspace's issues number in the
 * hundreds, so reading every match costs one or two small pages.
 */
export async function searchIssues(
  db: ScopedDb,
  permissions: readonly string[],
  settings: unknown,
  term: string,
  limit: number
): Promise<IssueSearchRow[]> {
  const q = term.trim().replace(/\s+/g, " ");
  if (!q) return [];
  const fields = issueCustomFieldsOf(settings);
  const columns = ["title", "customer", ...fields.map((field) => field.key)];

  // One `.or()` per word: PostgREST ANDs them, so every word is somewhere.
  const wordFilters = q.split(" ").map((word) => {
    const pattern = ilikeContains(word);
    const conditions = columns.map((column) => `${column}.ilike.${pattern}`);
    const number = issueNumberIn(word);
    if (number !== null) conditions.push(`number.eq.${number}`);
    return conditions.join(",");
  });
  const data = await selectAll<SearchedIssue>((from, to) => {
    let query = db.from("issues").select(SEARCH_COLUMNS).is("deletedAt", null);
    for (const filter of wordFilters) query = query.or(filter);
    return query.order("createdAt", { ascending: false }).order("id").range(from, to);
  });

  const keys = fields.map((field) => field.key);
  const labelOf = new Map(fields.map((field) => [field.key, field.label]));
  const scored = data
    .map((issue) => ({ issue, match: issueSearchScore(q, issue, keys) }))
    .filter(({ match }) => match.score > 0)
    .sort(
      (a, b) => b.match.score - a.match.score || b.issue.createdAt.localeCompare(a.issue.createdAt)
    )
    .slice(0, limit);

  const links = await linksOf(
    db,
    permissions,
    scored.map(({ issue }) => issue.id)
  );
  return scored.map(({ issue, match }) => {
    const value = match.field ? issue[match.field] : null;
    return {
      id: issue.id,
      number: issue.number,
      title: issue.title,
      customer: issue.customer,
      status: issue.status,
      display: displayOf(issue, links.get(issue.id) ?? []),
      createdAt: issue.createdAt,
      matchedField: match.field && value ? { label: labelOf.get(match.field) ?? "", value } : null,
      searchScore: match.score,
    };
  });
}
