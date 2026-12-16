import { ilikeContains } from "@/lib/validation";
import { OBSOLETE_STATE, RELEASED_STATE, WORK_IN_PROGRESS_STATE } from "@/lib/lifecycle-states";

/**
 * How the parts library is searched, filtered and sorted: shared by the list
 * (GET /api/parts) and its counts (GET /api/parts/counts), so a count beside
 * a filter is the number of rows that filter shows.
 */

/** The states the library offers as quick filters, in lifecycle order. */
export const PART_LIST_STATES = [
  WORK_IN_PROGRESS_STATE,
  "In Review",
  RELEASED_STATE,
  OBSOLETE_STATE,
] as const;

/** Columns the library may be sorted by. Anything else is refused. */
export const PART_SORT_KEYS = [
  "partNumber",
  "name",
  "category",
  "lifecycleState",
  "unitCost",
  "updatedAt",
] as const;
export type PartSortKey = (typeof PART_SORT_KEYS)[number];

interface Filterable<Q> {
  or(filters: string): Q;
  eq(column: string, value: string): Q;
}

/** Search on number, name and description, and the category filter ("all" is none). */
export function applyPartSearch<Q extends Filterable<Q>>(
  query: Q,
  { q, category }: { q?: string; category?: string }
): Q {
  let next = query;
  if (q) {
    const term = ilikeContains(q);
    next = next.or(`name.ilike.${term},partNumber.ilike.${term},description.ilike.${term}`);
  }
  if (category && category !== "all") next = next.eq("category", category);
  return next;
}
