import { useCallback, useState } from "react";

export type SortDir = "asc" | "desc";

/** Which column a table is sorted by, and which way. */
export interface SortState<K extends string = string> {
  key: K;
  dir: SortDir;
}

/** A value a column sorts on. Null and empty sort last, whichever the direction. */
export type SortValue = string | number | null | undefined;

/**
 * The sort after a click on `key`'s header: the same column flips, another
 * column starts at `firstDir`. Numbers and dates usually want "desc" first
 * (most parts, newest), names "asc".
 */
export function nextSort<K extends string>(
  current: SortState<K>,
  key: K,
  firstDir: SortDir = "asc"
): SortState<K> {
  if (current.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: firstDir };
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function isEmpty(v: SortValue): v is null | undefined | "" {
  return v === null || v === undefined || v === "";
}

/**
 * `rows` sorted by `sort`, for a list the page already holds whole (vendors,
 * lead times). Strings compare as people read them ("P-9" before "P-10",
 * case ignored); blanks go last both ways, so flipping the direction never
 * puts a column of dashes on top. Stable: equal rows keep their order.
 */
export function sortRows<T, K extends string>(
  rows: readonly T[],
  sort: SortState<K>,
  accessors: Record<K, (row: T) => SortValue>
): T[] {
  const get = accessors[sort.key];
  const sign = sort.dir === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: get(row) }))
    .sort((a, b) => {
      const aEmpty = isEmpty(a.value);
      const bEmpty = isEmpty(b.value);
      if (aEmpty || bEmpty) return aEmpty === bEmpty ? a.index - b.index : aEmpty ? 1 : -1;
      const diff =
        typeof a.value === "number" && typeof b.value === "number"
          ? a.value - b.value
          : collator.compare(String(a.value), String(b.value));
      return diff === 0 ? a.index - b.index : diff * sign;
    })
    .map((entry) => entry.row);
}

/** Sort state for a table, with the toggle its headers call. */
export function useTableSort<K extends string>(initial: SortState<K>) {
  const [sort, setSort] = useState(initial);
  const toggle = useCallback(
    (key: K, firstDir?: SortDir) => setSort((current) => nextSort(current, key, firstDir)),
    []
  );
  return { sort, toggle };
}
