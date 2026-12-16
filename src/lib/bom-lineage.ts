/**
 * Walking a BOM's revisions.
 *
 * Each revision of a BOM is its own row. `previousRevisionId` points back at
 * the revision it was made from; nothing points forward until the successor
 * is released, so the way forward is "which row names this one as its
 * previous".
 *
 * Two readers need the walk: the revision history panel, and a BOM share
 * link, which shows the released revision in effect, not the row the link
 * was made for (docs/decisions/supplier-access.md).
 */

export interface LineageRow {
  id: string;
  previousRevisionId: string | null;
}

export interface LineageReader<T extends LineageRow> {
  /** The live row with this id, or null. */
  byId(id: string): Promise<T | null>;
  /** The oldest live row made from this one, or null. */
  successorOf(id: string): Promise<T | null>;
}

/**
 * Chains are short: a BOM at revision Z has 25 ancestors. A corrupt
 * `previousRevisionId` cycle would otherwise spin against the database, so
 * the walk is bounded well above any real revision count.
 */
const MAX_CHAIN = 200;

/**
 * Every revision in the chain `start` belongs to, oldest first.
 *
 * The order comes from the links, never from timestamps: a bulk import
 * writes many rows in the same millisecond, and a tie would order two
 * revisions arbitrarily, which is the one thing a revision history must not
 * do.
 */
export async function walkBomLineage<T extends LineageRow>(
  reader: LineageReader<T>,
  start: T
): Promise<T[]> {
  // `seen` guards the cycle case, so a two-row loop ends at once instead of
  // after MAX_CHAIN round trips.
  const seen = new Set<string>([start.id]);

  const ancestors: T[] = [];
  let cursor: string | null = start.previousRevisionId;
  for (let i = 0; cursor && i < MAX_CHAIN; i++) {
    if (seen.has(cursor)) break;
    seen.add(cursor);
    const row = await reader.byId(cursor);
    if (!row) break; // deleted ancestor: the chain simply starts later
    ancestors.push(row);
    cursor = row.previousRevisionId;
  }

  // `revise` refuses to start a second open revision from one source, so in
  // practice there is one successor. If data ever does branch, the reader
  // returns the oldest, so the result is deterministic.
  const descendants: T[] = [];
  let head: string | null = start.id;
  for (let i = 0; head && i < MAX_CHAIN; i++) {
    const next = await reader.successorOf(head);
    if (!next || seen.has(next.id)) break;
    seen.add(next.id);
    descendants.push(next);
    head = next.id;
  }

  return [...ancestors.reverse(), start, ...descendants];
}
