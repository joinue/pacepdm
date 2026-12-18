import type { ScopedDb } from "@/lib/tenant-db";
import { selectAllIn } from "@/lib/paged-query";
import { describeSettingsChanges } from "@/lib/settings-changes";
import { describeChanges } from "@/lib/audit-changes";
import { PERMISSION_INFO } from "@/lib/permissions";
import { ilikeContains } from "@/lib/validation";
import { formatIssueNumber } from "@/lib/issues";
import { loadContext, parseCursor } from "@/lib/record-history";
import {
  describeHistoryRow,
  type AuditRow,
  type HistoryContext,
  type HistoryRecordType,
} from "@/lib/record-history-text";

/**
 * The tenant-wide audit log, a page at a time, searched and filtered on the
 * server.
 *
 * The page used to load the newest 200 rows and do everything else in the
 * browser. So the log ended at 200, a search looked only at those and only at
 * the text of each row, and a row named its record by type and nothing more,
 * with raw ids in the summary (`partId: c861…`).
 *
 * Here every row names its record and links to it, the summary is a sentence
 * (the one the record's own History uses, lib/record-history-text.ts), and a
 * search for "RVW-1001" finds the rows about that part *and* about the ECOs
 * and BOMs it was on and the files linked to it: the term is resolved to
 * records first, and the log is read for those records, not grepped for the
 * string.
 *
 * Callers gate on `audit.view`. Tenant scope comes from the scoped client.
 */

export interface AuditLogQuery {
  q?: string | null;
  action?: string | null;
  entityType?: string | null;
  /** A `tenant_users` id. */
  userId?: string | null;
  /** ISO instants bounding `createdAt`, both inclusive. */
  from?: string | null;
  to?: string | null;
  /** A cursor from `nextBefore`. */
  before?: string | null;
  limit?: number;
}

export interface AuditLogRow {
  id: string;
  createdAt: string;
  action: string;
  entityType: string;
  entityId: string;
  user: { fullName: string | null; email: string | null } | null;
  /** The record the row is about, by name. `href` is null when it has no page. */
  record: { label: string; href: string | null } | null;
  /** One sentence, never a raw id. */
  summary: string;
  /** A comment or a reason, when the event carried one. */
  detail: string | null;
  /** The row as stored, for the expander and the export. */
  details: Record<string, unknown> | null;
}

export interface AuditLogPage {
  rows: AuditLogRow[];
  /** Pass back as `before` for the next, older page. Null at the end. */
  nextBefore: string | null;
  /**
   * The search matched more records than one read can follow, so some rows
   * about the later matches may be missing. The page says so.
   */
  searchTruncated: boolean;
}

export const AUDIT_PAGE_SIZE = 100;
export const AUDIT_MAX_PAGE_SIZE = 200;

/** Records one search follows. Their ids ride in one filter, so it is bounded. */
const MAX_SEARCH_RECORDS = 100;
/** Direct matches taken per kind before following what they are on. */
const MATCHES_PER_KIND = 25;

/** Detail keys that hold a name someone might search for. */
const NAMED_DETAIL_KEYS = [
  "name",
  "partNumber",
  "ecoNumber",
  "title",
  "fileName",
  "fullName",
  "email",
  "reason",
];

const unique = (ids: (string | null | undefined)[]) => [
  ...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0)),
];

interface SearchTargets {
  entityIds: string[];
  userIds: string[];
  truncated: boolean;
}

/**
 * The records a search term means: the parts, files, ECOs and BOMs it names,
 * and what those are on. A part number brings in its ECOs, its BOMs and its
 * linked files; a file name brings in the ECOs that carried the file.
 */
export async function resolveAuditSearch(db: ScopedDb, term: string): Promise<SearchTargets> {
  const like = ilikeContains(term);
  const ids = async (table: string, columns: string[]) => {
    const { data } = await db
      .from(table)
      .select("id")
      .or(columns.map((c) => `${c}.ilike.${like}`).join(","))
      .order("id")
      .limit(MATCHES_PER_KIND);
    return ((data ?? []) as { id: string }[]).map((r) => r.id);
  };

  const [partIds, fileIds, ecoIds, bomIds, userIds] = await Promise.all([
    ids("parts", ["partNumber", "name"]),
    ids("files", ["name", "partNumber"]),
    ids("ecos", ["ecoNumber", "title"]),
    ids("boms", ["name"]),
    ids("tenant_users", ["fullName", "email"]),
  ]);

  // lint-conventions-allow: child-table-direct-query — each is keyed on ids
  // the tenant-scoped reads above returned.
  const follow = <T>(table: string, select: string, column: string, keys: string[]) =>
    selectAllIn<T>(keys, (chunk, from, to) =>
      db.from(table).select(select).in(column, chunk).order("id").range(from, to)
    );
  const [ecoItemsOfParts, ecoItemsOfFiles, bomItems, partFiles] = await Promise.all([
    follow<{ ecoId: string }>("eco_items", "id, ecoId", "partId", partIds),
    follow<{ ecoId: string }>("eco_items", "id, ecoId", "fileId", fileIds),
    follow<{ bomId: string }>("bom_items", "id, bomId", "partId", partIds),
    follow<{ fileId: string }>("part_files", "id, fileId", "partId", partIds),
  ]);

  // Direct matches first, so the cap drops what was followed, not what was named.
  const all = unique([
    ...partIds,
    ...fileIds,
    ...ecoIds,
    ...bomIds,
    ...ecoItemsOfParts.map((r) => r.ecoId),
    ...ecoItemsOfFiles.map((r) => r.ecoId),
    ...bomItems.map((r) => r.bomId),
    ...partFiles.map((r) => r.fileId),
  ]);
  return {
    entityIds: all.slice(0, MAX_SEARCH_RECORDS),
    userIds,
    truncated: all.length > MAX_SEARCH_RECORDS,
  };
}

export async function loadAuditLog(db: ScopedDb, query: AuditLogQuery): Promise<AuditLogPage> {
  const limit = Math.min(Math.max(query.limit ?? AUDIT_PAGE_SIZE, 1), AUDIT_MAX_PAGE_SIZE);
  const term = query.q?.trim() ?? "";

  let read = db
    .from("audit_logs")
    .select(
      "id, action, entityType, entityId, userId, details, createdAt, actorName, actorEmail, user:tenant_users!audit_logs_userId_fkey(fullName, email)"
    )
    .order("createdAt", { ascending: false })
    .order("id", { ascending: false })
    // One past the page, to know whether there is an older one.
    .limit(limit + 1);

  if (query.action) read = read.eq("action", query.action);
  if (query.entityType) read = read.eq("entityType", query.entityType);
  if (query.userId) read = read.eq("userId", query.userId);
  if (query.from) read = read.gte("createdAt", query.from);
  if (query.to) read = read.lte("createdAt", query.to);

  let searchTruncated = false;
  if (term) {
    const targets = await resolveAuditSearch(db, term);
    searchTruncated = targets.truncated;
    const like = ilikeContains(term);
    const any = [
      ...NAMED_DETAIL_KEYS.map((key) => `details->>${key}.ilike.${like}`),
      `action.ilike.${like}`,
    ];
    if (targets.entityIds.length > 0) any.push(`entityId.in.(${targets.entityIds.join(",")})`);
    if (targets.userIds.length > 0) any.push(`userId.in.(${targets.userIds.join(",")})`);
    read = read.or(any.join(","));
  }

  const cursor = parseCursor(query.before);
  if (cursor) {
    read = read.or(`createdAt.lt.${cursor.at},and(createdAt.eq.${cursor.at},id.lt.${cursor.id})`);
  }

  const { data, error } = await read;
  if (error) throw new Error(`Could not read the audit log: ${error.message}`);

  type Fetched = AuditRow & {
    user: { fullName: string | null; email: string | null } | null;
    actorName?: string | null;
    actorEmail?: string | null;
  };
  const fetched = (data ?? []) as unknown as Fetched[];
  const page = fetched.slice(0, limit);
  const last = page[page.length - 1];
  const nextBefore = fetched.length > limit && last ? `${last.createdAt}|${last.id}` : null;

  // Audit viewers see the whole workspace's log, so no file is left unnamed.
  const ctx = await loadContext(db, { type: "file", id: "" }, page, () => true);

  const rows = page.map((row): AuditLogRow => {
    const described = describeHistoryRow(row, {
      ...ctx,
      // Each row is read as its own record's history: the Record column names
      // the record, so the sentence does not repeat it.
      subject: { type: row.entityType as HistoryRecordType, id: row.entityId },
    });
    const record = recordOf(row, ctx);
    return {
      id: row.id,
      createdAt: row.createdAt,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      // The member's current name, or the one stamped on the row when it was
      // written (migration 091), should the member row ever be gone.
      user:
        row.user ??
        (row.actorName ? { fullName: row.actorName, email: row.actorEmail ?? null } : null),
      record,
      summary:
        described?.text ??
        auditOnlySentence(row) ??
        plainSummary(row.details, ctx, record?.label ?? null),
      detail: described?.detail ?? null,
      details: row.details ?? null,
    };
  });

  return { rows, nextBefore, searchTruncated };
}

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

/** The record a row is about: its name, and its page when it has one. */
export function recordOf(row: AuditRow, ctx: HistoryContext): AuditLogRow["record"] {
  const d = row.details ?? {};
  const { names } = ctx;
  switch (row.entityType) {
    case "file": {
      const known = names.files.get(row.entityId);
      const label = known ?? text(d.name) ?? text(d.fileName);
      return label ? { label, href: known ? `/vault?fileId=${row.entityId}` : null } : null;
    }
    case "part": {
      const known = names.parts.get(row.entityId);
      const label = known ?? text(d.partNumber) ?? text(d.name);
      return label ? { label, href: known ? `/parts?partId=${row.entityId}` : null } : null;
    }
    case "eco": {
      const known = names.ecos.get(row.entityId);
      const label = known ?? text(d.ecoNumber) ?? text(d.title);
      return label ? { label, href: known ? `/ecos/${row.entityId}` : null } : null;
    }
    case "bom": {
      const known = names.boms.get(row.entityId);
      const label = known ?? text(d.name);
      return label ? { label, href: known ? `/boms/${row.entityId}` : null } : null;
    }
    default: {
      const label =
        text(d.name) ?? text(d.title) ?? text(d.fullName) ?? text(d.email) ?? text(d.partNumber);
      return label ? { label, href: null } : null;
    }
  }
}

/** Events the audit log shows and a record's own History leaves out. */
function auditOnlySentence(row: AuditRow): string | null {
  // Older rows carry only the name: they fall through to the plain summary.
  if (row.action === "settings.update") return describeSettingsChanges(row.details?.changes);
  if (row.action === "role.update") {
    return describeChanges(row.details?.changes, {
      show: (key, value) =>
        key === "permissions" && typeof value === "string"
          ? (PERMISSION_INFO[value]?.label ?? (value === "*" ? "Everything" : null))
          : null,
    });
  }
  // An edit that recorded what it changed (lib/audit-changes.ts).
  const changed = describeChanges(row.details?.changes);
  if (changed) return changed;
  if (row.action !== "file.download") return null;
  const version = row.details?.version;
  return typeof version === "number" ? `Downloaded version ${version}.` : "Downloaded.";
}

const LOOKS_LIKE_AN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "toRevision" → "to revision". */
const words = (key: string) =>
  key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase();

/**
 * A row no sentence has been written for: its details as "key: value", with
 * every id either turned into the name it stands for or left out. A raw id
 * tells the reader nothing and looks like a fault.
 */
export function plainSummary(
  details: Record<string, unknown> | null,
  ctx: HistoryContext,
  /** The record's name, already in the Record column: not said twice. */
  recordLabel: string | null = null
): string {
  if (!details) return "";
  const { names } = ctx;
  const named: Record<string, [string, Map<string, string>]> = {
    partId: ["part", names.parts],
    fileId: ["file", names.files],
    ecoId: ["ECO", names.ecos],
    bomId: ["BOM", names.boms],
    userId: ["person", names.people],
  };
  const parts: string[] = [];
  for (const [key, value] of Object.entries(details)) {
    if (parts.length >= 3) break;
    if (named[key]) {
      const [label, lookup] = named[key];
      const name = typeof value === "string" ? lookup.get(value) : undefined;
      if (name) parts.push(`${label}: ${name}`);
      continue;
    }
    if (/(^id|Id|Ids|Key|Token)$/.test(key)) continue;
    if (typeof value === "number" || typeof value === "boolean") {
      parts.push(`${words(key)}: ${value}`);
    } else if (
      typeof value === "string" &&
      value.trim() &&
      value !== recordLabel &&
      !LOOKS_LIKE_AN_ID.test(value)
    ) {
      parts.push(`${words(key)}: ${value.length > 80 ? `${value.slice(0, 80)}…` : value}`);
    }
  }
  return parts.join(", ");
}

/**
 * The record each of these rows is about, for a feed everyone sees (the
 * dashboard's "Recent activity"): keyed by row id, and only records that
 * have a page.
 *
 * Unlike the audit log, this is not behind `audit.view`, so it names a file
 * only when `canSeeFolder` says the reader may open its folder, and never
 * from the row's stored details. A row about anything else, or about a file
 * out of the reader's sight, is simply left without a name.
 */
export interface ActivityRecord {
  label: string;
  /** Null once the record is deleted: it is named, with nowhere to go. */
  href: string | null;
}

export async function recordsForActivity(
  db: ScopedDb,
  rows: Array<{ id: string; entityType: string; entityId: string }>,
  canSeeFolder: (folderId: string) => boolean,
  /**
   * Projects are named only for a reader holding `project.view`: unreleased
   * work and its dates stay inside engineering (lib/permissions.ts). Issues
   * are readable by any session, so they are always named.
   */
  { canSeeProjects = false }: { canSeeProjects?: boolean } = {}
): Promise<Map<string, ActivityRecord>> {
  const idsOf = (type: string) =>
    unique(rows.filter((r) => r.entityType === type).map((r) => r.entityId));
  type Deletable = { id: string; deletedAt: string | null };

  const [files, parts, ecos, boms, issues, projects] = await Promise.all([
    selectAllIn<Deletable & { name: string; folderId: string }>(idsOf("file"), (chunk, from, to) =>
      db
        .from("files")
        .select("id, name, folderId, deletedAt")
        .in("id", chunk)
        .order("id")
        .range(from, to)
    ),
    selectAllIn<Deletable & { partNumber: string }>(idsOf("part"), (chunk, from, to) =>
      db
        .from("parts")
        .select("id, partNumber, deletedAt")
        .in("id", chunk)
        .order("id")
        .range(from, to)
    ),
    selectAllIn<Deletable & { ecoNumber: string }>(idsOf("eco"), (chunk, from, to) =>
      db.from("ecos").select("id, ecoNumber, deletedAt").in("id", chunk).order("id").range(from, to)
    ),
    selectAllIn<Deletable & { name: string; revision: string | null }>(
      idsOf("bom"),
      (chunk, from, to) =>
        db
          .from("boms")
          .select("id, name, revision, deletedAt")
          .in("id", chunk)
          .order("id")
          .range(from, to)
    ),
    selectAllIn<Deletable & { number: number; title: string }>(idsOf("issue"), (chunk, from, to) =>
      db
        .from("issues")
        .select("id, number, title, deletedAt")
        .in("id", chunk)
        .order("id")
        .range(from, to)
    ),
    selectAllIn<{ id: string; name: string }>(
      canSeeProjects ? idsOf("project") : [],
      (chunk, from, to) =>
        db.from("projects").select("id, name").in("id", chunk).order("id").range(from, to)
    ),
  ]);

  // A deleted record is still named, so "ECO Delete" says which ECO; it has
  // no page left to link to.
  const byRecord = new Map<string, ActivityRecord>();
  const put = (key: string, record: Deletable, label: string, href: string) =>
    byRecord.set(key, { label, href: record.deletedAt ? null : href });
  for (const f of files) {
    if (canSeeFolder(f.folderId)) put(`file:${f.id}`, f, f.name, `/vault?fileId=${f.id}`);
  }
  for (const p of parts) put(`part:${p.id}`, p, p.partNumber, `/parts?partId=${p.id}`);
  for (const e of ecos) put(`eco:${e.id}`, e, e.ecoNumber, `/ecos/${e.id}`);
  for (const b of boms) {
    put(`bom:${b.id}`, b, b.revision ? `${b.name} Rev ${b.revision}` : b.name, `/boms/${b.id}`);
  }
  for (const i of issues)
    put(`issue:${i.id}`, i, `${formatIssueNumber(i.number)} ${i.title}`, `/issues/${i.id}`);
  // An archived project keeps its card, so it keeps its link.
  for (const p of projects) {
    byRecord.set(`project:${p.id}`, { label: p.name, href: `/projects?project=${p.id}` });
  }

  const byRow = new Map<string, ActivityRecord>();
  for (const row of rows) {
    const record = byRecord.get(`${row.entityType}:${row.entityId}`);
    if (record) byRow.set(row.id, record);
  }
  return byRow;
}
