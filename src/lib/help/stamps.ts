import stamps from "./updated.json";

// When each article's words last changed, for the "Updated" line under its
// title.
//
// Nobody remembers to bump a date by hand, so nobody is asked to. `updated.json`
// holds, per article, the date and a fingerprint of the words it was true for.
// `stamps.test.ts` recomputes every fingerprint and fails when one no longer
// matches, naming the fix: `npm run help:stamp`, which re-dates exactly the
// articles whose words changed and leaves the rest alone. Reformatting a file
// changes no fingerprint (it is taken from the article's data, not its source
// text), and neither do keywords or related links.

export interface HelpStamp {
  /** `YYYY-MM-DD`. */
  updated: string;
  /** The fingerprint the date is true for. Null on an entry a person dated by
   * hand (a backdated article); the next stamp run adopts its date. */
  hash: string | null;
}

const STAMPS: Record<string, HelpStamp> = stamps;

/** The day an article's words last changed (`YYYY-MM-DD`), or null for one
 * not stamped yet. `ref` is `"category-slug/article-slug"`. */
export function helpArticleUpdated(ref: string): string | null {
  return STAMPS[ref]?.updated ?? null;
}

/** "November 11, 2026", the same on the server and every reader's device. */
export function formatHelpDate(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * What a stamp run would write, and what is out of date now.
 *
 * - An article whose fingerprint matches keeps its entry.
 * - One a person dated by hand (`hash: null`) keeps the date and gains the
 *   fingerprint.
 * - A new or changed article is dated `today`.
 *
 * `stale` lists every article the file does not already describe exactly, and
 * `orphans` the entries for articles that no longer exist; the gate is both
 * being empty.
 */
export function planHelpStamps(
  articles: { ref: string; hash: string }[],
  current: Record<string, HelpStamp>,
  today: string
): { next: Record<string, HelpStamp>; stale: string[]; orphans: string[] } {
  const next: Record<string, HelpStamp> = {};
  const stale: string[] = [];
  for (const { ref, hash } of [...articles].sort((a, b) => a.ref.localeCompare(b.ref))) {
    const prev = current[ref];
    if (prev?.hash === hash) {
      next[ref] = prev;
      continue;
    }
    stale.push(ref);
    next[ref] =
      prev && prev.hash === null ? { updated: prev.updated, hash } : { updated: today, hash };
  }
  const orphans = Object.keys(current).filter((ref) => !(ref in next));
  return { next, stale, orphans };
}
