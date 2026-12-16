import type { ScopedDb } from "@/lib/tenant-db";
import { nextRevision } from "@/lib/revision";

/**
 * When a file's revision letter moves.
 *
 * A revision letter describes content. A file released as Rev B and reopened
 * still holds exactly what was released as B until something new is checked
 * in, so that is when it becomes Rev C: at the first version checked in after
 * a release, not at the reopen. It used to move at the reopen, which made a
 * reopened, untouched file claim a revision that did not exist yet, put two
 * letters on the same bytes (the header said C, the Versions tab said B), and
 * left a reopen made by mistake with no way back but releasing an empty
 * Rev C. See docs/decisions/revisions.md.
 *
 * Nothing extra is stored to know "is this the first check-in since the
 * release". The released version's own row holds the letter it was checked in
 * under; if the file is still at that letter, the letter has not moved since
 * the release, and this version is the one that moves it. That also leaves a
 * file reopened under the old rule alone: its letter already moved at the
 * reopen, so it no longer matches and is not moved twice.
 */
export interface NewVersionRevision {
  /** The letter the new version is checked in under, and the file is then at. */
  revision: string;
  /** True when this check-in starts that revision. */
  started: boolean;
}

export interface RevisableFile {
  id: string;
  revision: string;
  /** The version current the last time the file was released; null if never. */
  releasedVersion?: number | null;
}

/** The letter the released version was checked in under; null when never released. */
export async function releasedRevisionOf(
  db: ScopedDb,
  file: RevisableFile
): Promise<string | null> {
  if (file.releasedVersion == null) return null;
  // lint-conventions-allow: child-table-direct-query — keyed on a file the
  // caller loaded through the scoped client.
  const { data, error } = await db
    .from("file_versions")
    .select("revision")
    .eq("fileId", file.id)
    .eq("version", file.releasedVersion)
    .maybeSingle();
  if (error) throw new Error(`Could not read the released version: ${error.message}`);
  return (data?.revision as string | null | undefined) ?? null;
}

export async function revisionForNewVersion(
  db: ScopedDb,
  file: RevisableFile
): Promise<NewVersionRevision> {
  const released = await releasedRevisionOf(db, file);
  // Never released, or already past the released letter: same revision.
  if (released === null || released !== file.revision) {
    return { revision: file.revision, started: false };
  }
  // A letter the sequence cannot continue from is left as it is rather than
  // stopping someone's check-in. The reopen itself refuses such a file, and a
  // starting revision is checked on upload, so this is a file from before
  // either check.
  const next = nextRevision(file.revision);
  return next
    ? { revision: next.next, started: true }
    : { revision: file.revision, started: false };
}

/**
 * Has anything been checked in since the file was last released? False for a
 * file that was never released. A reopen can be cancelled only while this is
 * false: the file still holds exactly what was released.
 */
export function changedSinceRelease(file: {
  currentVersion: number;
  releasedVersion?: number | null;
}): boolean {
  return file.releasedVersion != null && file.currentVersion !== file.releasedVersion;
}
