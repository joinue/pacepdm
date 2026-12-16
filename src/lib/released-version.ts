import { isObsoleteState, isReleasedState } from "@/lib/lifecycle-states";

/**
 * Which version of a file is the released one. The single rule for it.
 *
 * `files.releasedVersion` (migration 074) is the version that was current the
 * last time the file sat in the Released state; a trigger stamps it. Supplier
 * file links were its first reader. The vault, the part sheet and part
 * packages read it through here too, so a file reopened for its next revision
 * still has an answer to "which one do I build from": the released version,
 * not the newest check-in.
 *
 * Do not write a second rule for this. See docs/decisions/supplier-access.md.
 *
 * No server imports: safe in client components.
 */

export interface ReleasableFile {
  currentVersion: number;
  lifecycleState: string | null;
  /** Migration 074. Undefined until it is applied; null when never released. */
  releasedVersion?: number | null;
  /**
   * Migration 077: when the file last entered the Released state. Undefined
   * until it is applied; null when never released, or released before it with
   * no audit row to date it from.
   */
  releasedAt?: string | null;
}

/**
 * The version that was current the last time the file was Released, or null
 * when it never has been.
 *
 * Before migration 074 there is no `releasedVersion`; a file that is Released
 * now is then the best evidence there is.
 */
export function releasedVersionOf(file: ReleasableFile): number | null {
  return (
    file.releasedVersion ?? (isReleasedState(file.lifecycleState) ? file.currentVersion : null)
  );
}

export interface SharedFileVersion {
  version: number;
  /** Not the released version: the viewer must say so. */
  isPreliminary: boolean;
}

/**
 * The version of a file a share link or a part package hands over, or null
 * when there is nothing it may show.
 *
 * Released-only gets the version that was current when the file was last
 * Released, not whatever was checked in since. A link that opted into work in
 * progress gets the current version, flagged preliminary unless it is that
 * same released version.
 */
export function pickSharedFileVersion(
  file: ReleasableFile,
  includeWip: boolean
): SharedFileVersion | null {
  const releasedVersion = releasedVersionOf(file);
  if (!includeWip) {
    return releasedVersion === null ? null : { version: releasedVersion, isPreliminary: false };
  }
  return {
    version: file.currentVersion,
    isPreliminary: releasedVersion !== file.currentVersion,
  };
}

/**
 * The version of a file a part hands over, on its sheet and in its package.
 *
 * The share-link rule, with one addition: an Obsolete file is never handed
 * over. Its `releasedVersion` still names the version that was once released,
 * and "preliminary" would be the wrong label for a withdrawn drawing, so it is
 * left out whichever kind of reader asks.
 */
export function pickPartDocumentVersion(
  file: ReleasableFile,
  includeWip: boolean
): SharedFileVersion | null {
  if (isObsoleteState(file.lifecycleState)) return null;
  return pickSharedFileVersion(file, includeWip);
}

/**
 * Where a file stands against its own released version: what the vault and
 * the part sheet say about it.
 *
 *   released        the current version is the released one
 *   in-work         there is a released version, and newer unapproved work
 *   never-released  nothing to build from yet
 *   obsolete        withdrawn; whatever was released is not to be built from
 */
export type ReleaseStanding =
  | { kind: "released"; releasedVersion: number }
  | { kind: "in-work"; releasedVersion: number; currentVersion: number }
  | { kind: "never-released" }
  | { kind: "obsolete"; releasedVersion: number | null };

export function releaseStanding(file: ReleasableFile): ReleaseStanding {
  const releasedVersion = releasedVersionOf(file);
  if (isObsoleteState(file.lifecycleState)) return { kind: "obsolete", releasedVersion };
  if (releasedVersion === null) return { kind: "never-released" };
  if (releasedVersion === file.currentVersion && isReleasedState(file.lifecycleState)) {
    return { kind: "released", releasedVersion };
  }
  return { kind: "in-work", releasedVersion, currentVersion: file.currentVersion };
}

/** What is known about the released version of a file, for display. */
export interface ReleasedVersionInfo {
  version: number;
  /**
   * The letter that version was checked in under (`file_versions.revision`).
   * Not `files.revision`, which moves on when the file is reopened.
   */
  revision: string | null;
  /** When that version was checked in. Not the date it was released. */
  checkedInAt: string | null;
  /**
   * When it was released (`files.releasedAt`, migration 077). Null when that
   * is not known; never filled in from the check-in date, which can be weeks
   * earlier.
   */
  releasedAt: string | null;
}

/**
 * The released version's own row out of a file's version list, or null when
 * the file has never been released.
 */
export function releasedVersionInfo(
  file: ReleasableFile,
  versions: ReadonlyArray<{ version: number; revision?: string | null; createdAt?: string | null }>
): ReleasedVersionInfo | null {
  const version = releasedVersionOf(file);
  if (version === null) return null;
  const row = versions.find((v) => v.version === version);
  return {
    version,
    revision: row?.revision ?? null,
    checkedInAt: row?.createdAt ?? null,
    releasedAt: file.releasedAt ?? null,
  };
}
