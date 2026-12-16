// What a post or an issue is about: a part, a file, an ECO or a release.
//
// An update says "the bracket changed"; an issue says "the bracket cracks".
// Either may name the record it means, so the reader lands on the part and
// not on a search for it. It is a pointer and nothing more: naming a record
// changes nothing about it.
//
// Client-safe: plain data. The picker, the chips and the routes share it. The
// database side, which checks an id belongs to the caller's workspace and
// that the reader may see a file's name, is in `record-refs-server.ts`.

export const RECORD_KINDS = ["part", "file", "eco", "release"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

/** The column each kind is stored in, on a post and on an issue. */
export const RECORD_ID_COLUMN = {
  part: "partId",
  file: "fileId",
  eco: "ecoId",
  release: "releaseId",
} as const satisfies Record<RecordKind, string>;

export type RecordIdColumn = (typeof RECORD_ID_COLUMN)[RecordKind];

export const RECORD_KIND_LABELS: Record<RecordKind, string> = {
  part: "Part",
  file: "File",
  eco: "ECO",
  release: "Release",
};

/**
 * A record as something else names it.
 *
 * `label` and `href` are null for a file in a folder the reader cannot open:
 * they are told a file is named, and not which.
 */
export interface RecordRef {
  kind: RecordKind;
  id: string;
  label: string | null;
  href: string | null;
}

/** A record someone has just picked, before it is saved. */
export interface PickedRecord {
  kind: RecordKind;
  id: string;
  label: string;
}

/** Where a record opens. Always the record itself, never its list. */
export function recordHref(kind: RecordKind, id: string): string {
  if (kind === "part") return `/parts?partId=${id}`;
  if (kind === "file") return `/vault?fileId=${id}`;
  if (kind === "eco") return `/ecos/${id}`;
  return `/releases/${id}`;
}

/** What is shown for a record whose name the reader is not given. */
export function unnamedRecordLabel(kind: RecordKind): string {
  return kind === "file" ? "A file you do not have access to" : `A ${RECORD_KIND_LABELS[kind]}`;
}

/**
 * The ids a request sends when something new is written, from what was
 * picked: `{ partId: "…" }`. A kind nothing was picked for is left out, so a
 * post about nothing in particular sends nothing extra.
 */
export function pickedToIds(
  kinds: readonly RecordKind[],
  picked: readonly PickedRecord[]
): Partial<Record<RecordIdColumn, string>> {
  const ids: Partial<Record<RecordIdColumn, string>> = {};
  for (const kind of kinds) {
    const id = picked.find((record) => record.kind === kind)?.id;
    if (id) ids[RECORD_ID_COLUMN[kind]] = id;
  }
  return ids;
}

/**
 * The ids to send when something already saved is edited: only the kinds
 * whose record changed.
 *
 * Not simply "everything picked": a record the reader was not given the name
 * of is not among the picker's values, and sending null for it would unlink
 * a file the person could not even see.
 */
export function changedRecordIds(
  kinds: readonly RecordKind[],
  before: readonly RecordRef[] | undefined,
  picked: readonly PickedRecord[]
): Partial<Record<RecordIdColumn, string | null>> {
  const ids: Partial<Record<RecordIdColumn, string | null>> = {};
  for (const kind of kinds) {
    const was = (before ?? []).find((ref) => ref.kind === kind);
    // Unnamed, so never offered for change: leave it as it is.
    if (was && was.label === null) continue;
    const now = picked.find((record) => record.kind === kind)?.id ?? null;
    if (now !== (was?.id ?? null)) ids[RECORD_ID_COLUMN[kind]] = now;
  }
  return ids;
}

/** Saved refs as picker values, leaving out any the reader was not given the name of. */
export function refsToPicked(refs: readonly RecordRef[] | undefined): PickedRecord[] {
  return (refs ?? [])
    .filter((ref): ref is RecordRef & { label: string } => ref.label !== null)
    .map(({ kind, id, label }) => ({ kind, id, label }));
}
