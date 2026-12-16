"use client";

import { useMemo } from "react";
import { useFetch } from "@/hooks/use-fetch";
import { LIFECYCLES_URL } from "@/lib/lifecycle-states";

/** What a state filter offers until the workspace's own states have loaded. */
const SEEDED_STATES = ["WIP", "In Review", "Released", "Obsolete"];

interface LifecycleWithStates {
  states?: { name: string; sortOrder?: number | null }[];
}

/**
 * The names of this workspace's lifecycle states, in lifecycle order, for a
 * "State" filter.
 *
 * The filters on Parts and Search listed WIP, In Review, Released and
 * Obsolete as fixed options, although a workspace can rename its states or
 * add its own (Admin → Lifecycle): a file in "Checked" could not be filtered
 * for, and a workspace that renamed "In Review" was offered a state it does
 * not have. The seeded four stand in until the real list arrives, and if it
 * cannot be read.
 */
export function useLifecycleStateNames(): string[] {
  const { data } = useFetch<LifecycleWithStates[]>(LIFECYCLES_URL);
  return useMemo(() => {
    if (!Array.isArray(data)) return SEEDED_STATES;
    const seen = new Map<string, number>();
    for (const lifecycle of data) {
      for (const state of lifecycle.states ?? []) {
        if (!seen.has(state.name)) seen.set(state.name, state.sortOrder ?? seen.size);
      }
    }
    const names = [...seen.entries()].sort((a, b) => a[1] - b[1]).map(([name]) => name);
    return names.length > 0 ? names : SEEDED_STATES;
  }, [data]);
}
