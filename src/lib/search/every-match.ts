/**
 * For the kinds search ranks on the server (issues, projects, vendors): every
 * row holding each typed word in one of `columns`, read whole so that nothing
 * is cut before it is scored (docs/decisions/search.md). Paged, as every read
 * here is (src/lib/paged-query.ts). Server only.
 */

import { selectAll } from "@/lib/paged-query";
import type { ScopedDb } from "@/lib/tenant-db";
import { ilikeContains } from "@/lib/validation";

type Query = ReturnType<ReturnType<ScopedDb["from"]>["select"]>;

export async function everyMatch<T>(
  db: ScopedDb,
  {
    table,
    select,
    columns,
    term,
    extra,
    where,
  }: {
    table: string;
    select: string;
    /** Text columns a word may be in. */
    columns: readonly string[];
    term: string;
    /** More conditions a word may meet instead ("number.eq.42"). */
    extra?: (word: string) => string[];
    /** Filters every row must pass (not deleted). */
    where?: (query: Query) => Query;
  }
): Promise<T[]> {
  const words = term.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  // One `.or()` per word: PostgREST ANDs them, so every word is somewhere.
  const filters = words.map((word) => {
    const pattern = ilikeContains(word);
    return [
      ...columns.map((column) => `${column}.ilike.${pattern}`),
      ...(extra?.(word) ?? []),
    ].join(",");
  });
  return selectAll<T>((from, to) => {
    let query = db.from(table).select(select);
    if (where) query = where(query);
    for (const filter of filters) query = query.or(filter);
    return query.order("id").range(from, to);
  });
}
