import type { ScopedDb } from "@/lib/tenant-db";
import { selectAllIn } from "@/lib/paged-query";
import {
  describeHistoryRow,
  type AuditRow,
  type FileVersionFact,
  type HistoryContext,
  type HistoryRecordType,
} from "@/lib/record-history-text";

/**
 * A record's own history: what happened to this file, part, ECO or BOM, newest
 * first, one line an event.
 *
 * The audit log already held all of it. But the audit log is one tenant-wide
 * list behind `audit.view`, which only Admins and Managers hold, so the
 * engineer looking at a drawing could not see who released it or why it was
 * reopened. This reads the same rows for one record and is gated by the right
 * to view that record, nothing more: the route resolves the record first, and
 * this takes it from there.
 *
 * A record's history includes rows logged against the records it depends on:
 *
 *   file   its own rows. Approval requests and decisions for it, and the ECOs
 *          that released it, are logged against the file itself.
 *   part   its own rows, the status changes of the ECOs that carried it, and
 *          the state changes of its documents.
 *   ECO    its own rows: items and approval decisions are logged against it.
 *   BOM    its own rows.
 *
 * Tenant scope comes from the scoped client: `audit_logs` has a tenantId, so
 * every read here is filtered to the caller's tenant.
 */

export interface HistoryEvent {
  id: string;
  /** When it happened (the audit row's createdAt). */
  at: string;
  action: string;
  /** Who did it. Null for the system, or someone since removed. */
  actor: string | null;
  text: string;
  detail: string | null;
  link: { href: string; label: string } | null;
}

export interface HistoryPage {
  events: HistoryEvent[];
  /** Pass back as `before` for the next, older page. Null at the end. */
  nextBefore: string | null;
}

export const HISTORY_PAGE_SIZE = 50;
export const HISTORY_MAX_PAGE_SIZE = 100;

/** Related ECOs and documents a part's history follows. Far more than a part has. */
const MAX_RELATED = 60;

/** What of a related record's rows belongs in a part's history. */
const ECO_ACTIONS_ON_A_PART = ["eco.status_change", "eco.implemented"];
const FILE_ACTIONS_ON_A_PART = [
  "file.transition",
  "file.bulk_transition",
  "file.transition.approved",
  "file.eco_implemented",
  "file.eco_obsoleted",
];

export interface LoadHistoryOptions {
  limit?: number;
  /** A cursor from `nextBefore`: `<createdAt>|<id>` of the last row seen. */
  before?: string | null;
  /**
   * May the caller see this file? A part's history mentions its documents by
   * name, and a file in a folder the caller cannot view must not be named.
   */
  canSeeFile?: (file: { id: string; folderId: string | null }) => boolean;
}

export async function loadRecordHistory(
  db: ScopedDb,
  subject: { type: HistoryRecordType; id: string },
  options: LoadHistoryOptions = {}
): Promise<HistoryPage> {
  const limit = Math.min(Math.max(options.limit ?? HISTORY_PAGE_SIZE, 1), HISTORY_MAX_PAGE_SIZE);
  const canSeeFile = options.canSeeFile ?? (() => true);

  // ── Which records' rows make up this history ────────────────────────────
  const related = { ecoIds: [] as string[], fileIds: [] as string[] };
  if (subject.type === "part") {
    const [ecoItems, partFiles] = await Promise.all([
      // lint-conventions-allow: child-table-direct-query — keyed on a part the
      // route resolved through the scoped client before calling this.
      db.from("eco_items").select("ecoId").eq("partId", subject.id).limit(MAX_RELATED),
      // lint-conventions-allow: child-table-direct-query — as above.
      db
        .from("part_files")
        .select("fileId, file:files!part_files_fileId_fkey(id, folderId, deletedAt)")
        .eq("partId", subject.id)
        .limit(MAX_RELATED),
    ]);
    related.ecoIds = unique(((ecoItems.data ?? []) as { ecoId: string }[]).map((r) => r.ecoId));
    related.fileIds = unique(
      (
        (partFiles.data ?? []) as unknown as {
          file: { id: string; folderId: string | null; deletedAt: string | null } | null;
        }[]
      )
        .map((r) => r.file)
        .filter((f): f is NonNullable<typeof f> => !!f && !f.deletedAt && canSeeFile(f))
        .map((f) => f.id)
    );
  }

  // ── The rows: one bounded read, newest first ────────────────────────────
  const targets = [`and(entityType.eq.${subject.type},entityId.eq.${subject.id})`];
  if (related.ecoIds.length > 0) {
    targets.push(
      `and(entityType.eq.eco,entityId.in.(${related.ecoIds.join(",")}),action.in.(${ECO_ACTIONS_ON_A_PART.join(",")}))`
    );
  }
  if (related.fileIds.length > 0) {
    targets.push(
      `and(entityType.eq.file,entityId.in.(${related.fileIds.join(",")}),action.in.(${FILE_ACTIONS_ON_A_PART.join(",")}))`
    );
  }

  let query = db
    .from("audit_logs")
    .select("id, action, entityType, entityId, userId, details, createdAt")
    .or(targets.join(","))
    .order("createdAt", { ascending: false })
    .order("id", { ascending: false })
    // One past the page, to know whether there is an older one.
    .limit(limit + 1);
  const cursor = parseCursor(options.before);
  if (cursor) {
    // Rows written in one statement share a timestamp to the millisecond
    // (`implement_eco` stamps all of its rows with one), so the id breaks ties.
    query = query.or(`createdAt.lt.${cursor.at},and(createdAt.eq.${cursor.at},id.lt.${cursor.id})`);
  }
  const { data, error } = await query;
  if (error) throw new Error(`Could not read the history: ${error.message}`);

  const fetched = (data ?? []) as AuditRow[];
  const rows = fetched.slice(0, limit);
  const last = rows[rows.length - 1];
  const nextBefore = fetched.length > limit && last ? `${last.createdAt}|${last.id}` : null;

  // ── What the sentences need by name ─────────────────────────────────────
  const ctx = await loadContext(db, subject, rows, canSeeFile);

  const events: HistoryEvent[] = [];
  for (const row of rows) {
    const described = describeHistoryRow(row, ctx);
    if (!described) continue;
    events.push({
      id: row.id,
      at: row.createdAt,
      action: row.action,
      actor: row.userId ? (ctx.names.people.get(row.userId) ?? null) : null,
      ...described,
    });
  }
  return { events, nextBefore };
}

export function parseCursor(before: string | null | undefined): { at: string; id: string } | null {
  if (!before) return null;
  const cut = before.lastIndexOf("|");
  if (cut <= 0) return null;
  const at = before.slice(0, cut);
  const id = before.slice(cut + 1);
  // Both go into a PostgREST filter string, so both must be exactly what they
  // claim to be: a timestamp and a row id.
  if (!/^[0-9T:.+\-Z ]{10,40}$/.test(at) || !/^[A-Za-z0-9-]{1,64}$/.test(id)) return null;
  return { at, id };
}

const unique = (ids: (string | null | undefined)[]) => [
  ...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0)),
];

const idsIn = (rows: AuditRow[], key: string) =>
  unique(rows.map((row) => (row.details?.[key] as string | null | undefined) ?? null));

/** The names, versions and people the page's rows refer to. */
export async function loadContext(
  db: ScopedDb,
  subject: { type: HistoryRecordType; id: string },
  rows: AuditRow[],
  canSeeFile: (file: { id: string; folderId: string | null }) => boolean
): Promise<HistoryContext> {
  const byType = (type: string) =>
    unique(rows.filter((r) => r.entityType === type).map((r) => r.entityId));

  const fileIds = unique([...byType("file"), ...idsIn(rows, "fileId")]);
  const partIds = unique([...byType("part"), ...idsIn(rows, "partId")]);
  const ecoIds = unique([...byType("eco"), ...idsIn(rows, "ecoId")]);
  const bomIds = unique([...byType("bom"), ...idsIn(rows, "bomId")]);
  const userIds = unique(rows.map((r) => r.userId));
  // Versions for files whose own rows are on the page: check-in comments and
  // the letter a release was made at.
  const versionFileIds = byType("file");

  const [files, parts, ecos, boms, people, releases, versions] = await Promise.all([
    selectAllIn<{ id: string; name: string; folderId: string | null }>(fileIds, (chunk, from, to) =>
      db.from("files").select("id, name, folderId").in("id", chunk).order("id").range(from, to)
    ),
    selectAllIn<{ id: string; partNumber: string }>(partIds, (chunk, from, to) =>
      db.from("parts").select("id, partNumber").in("id", chunk).order("id").range(from, to)
    ),
    selectAllIn<{ id: string; ecoNumber: string }>(ecoIds, (chunk, from, to) =>
      db.from("ecos").select("id, ecoNumber").in("id", chunk).order("id").range(from, to)
    ),
    selectAllIn<{ id: string; name: string; revision: string | null }>(bomIds, (chunk, from, to) =>
      db.from("boms").select("id, name, revision").in("id", chunk).order("id").range(from, to)
    ),
    selectAllIn<{ id: string; fullName: string | null }>(userIds, (chunk, from, to) =>
      db.from("tenant_users").select("id, fullName").in("id", chunk).order("id").range(from, to)
    ),
    selectAllIn<{ id: string; ecoId: string }>(
      subject.type === "eco" ? [subject.id] : [],
      (chunk, from, to) =>
        db.from("releases").select("id, ecoId").in("ecoId", chunk).order("id").range(from, to)
    ),
    selectAllIn<FileVersionFact & { fileId: string }>(versionFileIds, (chunk, from, to) =>
      // lint-conventions-allow: child-table-direct-query — `file_versions` has
      // no tenantId; these ids come from audit rows the scoped read returned,
      // for files the route or the part's links already resolved.
      db
        .from("file_versions")
        .select("fileId, version, revision, comment, createdAt")
        .in("fileId", chunk)
        .order("fileId")
        .order("version")
        .range(from, to)
    ),
  ]);

  const versionsByFile = new Map<string, FileVersionFact[]>();
  for (const v of versions) {
    const list = versionsByFile.get(v.fileId) ?? [];
    list.push(v);
    versionsByFile.set(v.fileId, list);
  }

  return {
    subject,
    names: {
      people: new Map(people.map((p) => [p.id, p.fullName ?? "Someone"])),
      // A file the caller may not see is left unnamed: the sentence then says
      // "a file".
      files: new Map(files.filter((f) => canSeeFile(f)).map((f) => [f.id, f.name])),
      parts: new Map(parts.map((p) => [p.id, p.partNumber])),
      ecos: new Map(ecos.map((e) => [e.id, e.ecoNumber])),
      boms: new Map(boms.map((b) => [b.id, b.revision ? `${b.name} Rev ${b.revision}` : b.name])),
      releases: new Map(releases.map((r) => [r.ecoId, r.id])),
    },
    versions: versionsByFile,
    rows,
  };
}
