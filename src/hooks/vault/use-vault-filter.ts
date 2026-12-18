"use client";

import { useState, useMemo, useCallback } from "react";
import type { FileItem } from "@/components/vault/vault-types";

/** The columns the file list can be sorted by: its own, or a custom property's. */
export type VaultSortKey = "name" | "partNumber" | "updatedAt" | `prop:${string}`;
export type VaultSort = { key: VaultSortKey; dir: "asc" | "desc" } | null;

// Natural order, so "Bracket 2" sorts before "Bracket 10" and part numbers
// with differing digit counts still line up.
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** A file's value for a sort key that names a property, or "" without one. */
function propertyOf(file: FileItem, key: VaultSortKey): string {
  return key.startsWith("prop:") ? (file.properties?.[key.slice(5)] ?? "") : "";
}

function compareFiles(a: FileItem, b: FileItem, key: VaultSortKey): number {
  if (key === "updatedAt") return a.updatedAt.localeCompare(b.updatedAt);
  if (key.startsWith("prop:")) {
    const x = propertyOf(a, key);
    const y = propertyOf(b, key);
    // Numbers compare as numbers: the collator reads "1.5" after "1.25".
    const nx = Number(x);
    const ny = Number(y);
    if (x !== "" && y !== "" && Number.isFinite(nx) && Number.isFinite(ny)) return nx - ny;
    return collator.compare(x, y);
  }
  if (key === "partNumber") {
    // A file with no part number sorts after every file that has one,
    // whichever way the column is sorted; see `sortFiles`.
    return collator.compare(a.partNumber ?? "", b.partNumber ?? "");
  }
  return collator.compare(a.name, b.name);
}

/**
 * Sort a listing for display. `null` keeps the server's order, which the flat
 * views rely on ("oldest first" for checkouts). Files without a part number
 * stay at the bottom when sorting by part number, in either direction.
 */
export function sortFiles(files: FileItem[], sort: VaultSort): FileItem[] {
  if (!sort) return files;
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...files].sort((a, b) => {
    if (sort.key === "partNumber" && !a.partNumber !== !b.partNumber) {
      return a.partNumber ? -1 : 1;
    }
    // Likewise a file without the property, under its column.
    if (sort.key.startsWith("prop:") && !propertyOf(a, sort.key) !== !propertyOf(b, sort.key)) {
      return propertyOf(a, sort.key) ? -1 : 1;
    }
    return sign * compareFiles(a, b, sort.key);
  });
}

/** Header click: ascending, then descending, then back to the server's order. */
export function nextSort(current: VaultSort, key: VaultSortKey): VaultSort {
  if (!current || current.key !== key) return { key, dir: key === "updatedAt" ? "desc" : "asc" };
  const first = key === "updatedAt" ? "desc" : "asc";
  return current.dir === first ? { key, dir: first === "asc" ? "desc" : "asc" } : null;
}

/**
 * Client-side search, lifecycle-state filter and column sort for the file list.
 *
 * Memoizes both the filtered file list and the unique-states list so
 * downstream components don't re-render on unrelated changes.
 */
export function useVaultFilter(files: FileItem[]) {
  const [searchQuery, setSearchQuery] = useState("");
  const [filterState, setFilterState] = useState<string>("all");
  const [sort, setSort] = useState<VaultSort>(null);

  const filteredFiles = useMemo(() => {
    const matching = files.filter((f) => {
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        // A property's value counts too: "6061" finds the files made of it.
        const inProperties = Object.values(f.properties ?? {}).some((v) =>
          v.toLowerCase().includes(q)
        );
        if (
          !f.name.toLowerCase().includes(q) &&
          !(f.partNumber || "").toLowerCase().includes(q) &&
          !inProperties
        ) {
          return false;
        }
      }
      if (filterState !== "all" && f.lifecycleState !== filterState) return false;
      return true;
    });
    return sortFiles(matching, sort);
  }, [files, searchQuery, filterState, sort]);

  const lifecycleStates = useMemo(() => [...new Set(files.map((f) => f.lifecycleState))], [files]);

  const toggleSort = useCallback((key: VaultSortKey) => setSort((s) => nextSort(s, key)), []);

  return {
    searchQuery,
    setSearchQuery,
    filterState,
    setFilterState,
    filteredFiles,
    lifecycleStates,
    sort,
    toggleSort,
  };
}
