/**
 * How a file's revision and version are written for a person.
 *
 * They are two things. A **version** is every check-in (1, 2, 3…). A
 * **revision** is a released step (A, B, C…), and several versions are
 * usually checked in under one revision before it is released. The app used
 * to fuse them as "B.3", which reads as one number and explained neither.
 *
 * No imports: safe in client components.
 */

/** The one line of help, wherever the pair is first explained. */
export const REVISION_AND_VERSION_HELP =
  "A version is every check-in. A revision is a released step: several versions are usually checked in before a revision is released.";

/** "Rev B (version 3)": in a sentence. */
export function revisionAndVersion(revision: string | null | undefined, version: number): string {
  return revision ? `Rev ${revision} (version ${version})` : `version ${version}`;
}

/** "Rev B · v3": where space is short (a table cell, a header line, a list row). */
export function revisionAndVersionShort(
  revision: string | null | undefined,
  version: number
): string {
  return revision ? `Rev ${revision} · v${version}` : `v${version}`;
}
