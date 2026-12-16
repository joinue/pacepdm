"use client";

import { useEffect, useReducer, useState } from "react";
import { fetchJson, errorMessage, isAbortError } from "@/lib/api-client";
import { MIN_SEARCH, PALETTE_LIMIT, TermCache, type PaletteResults } from "@/lib/search/palette";

/**
 * Idle time after the last keystroke before a search fires. Short, because a
 * term typed past is aborted, which makes an early fire cheap.
 */
export const DEBOUNCE_MS = 150;

/** Module-wide, so reopening the palette on a term already searched is instant. */
const cache = new TermCache<PaletteResults>();

/** The cache key: a term's answer differs per caller (folder ACLs), so it is per user. */
const cacheKey = (identity: string, term: string) => `${identity}\u0000${term.toLowerCase()}`;

export function paletteSearchUrl(term: string): string {
  return `/api/search?${new URLSearchParams({ q: term, limit: String(PALETTE_LIMIT) })}`;
}

interface PaletteSearch {
  /** The rows on screen: the typed term's answer, or the last one while it loads. */
  data: PaletteResults | null;
  /** The term `data` answers, for ranking rows against what they matched. */
  dataTerm: string;
  /** The typed term has not been answered yet (debounce or request in flight). */
  loading: boolean;
  /** The server's message for the typed term, when its search failed. */
  error: string | null;
}

/**
 * The palette's server search. Unlike a plain debounced fetch it never blanks:
 * while a term loads, the previous term's rows stay up and refine in place, so
 * typing reads as narrowing rather than as a flicker between results and a
 * spinner. A superseded request is aborted, so a slow answer for "bra" can
 * never land on top of the answer for "bracket".
 */
export function usePaletteSearch(term: string, identity: string, enabled: boolean): PaletteSearch {
  const trimmed = term.trim();
  const searchable = trimmed.length >= MIN_SEARCH;
  const [debounced, setDebounced] = useState(trimmed);
  const [shown, setShown] = useState<{ term: string; data: PaletteResults } | null>(null);
  const [failed, setFailed] = useState<{ term: string; message: string } | null>(null);
  // Re-renders after a fetch lands in the cache, which is outside React.
  const [, bump] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(trimmed), DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [trimmed]);

  useEffect(() => {
    if (!enabled || debounced.length < MIN_SEARCH) return;
    const key = cacheKey(identity, debounced);
    const cached = cache.get(key);
    if (cached) {
      // Promise-deferred so the effect does not set state synchronously.
      void Promise.resolve().then(() => setShown({ term: debounced, data: cached }));
      return;
    }
    const controller = new AbortController();
    fetchJson<PaletteResults>(paletteSearchUrl(debounced), { signal: controller.signal })
      .then((data) => {
        cache.set(key, data);
        setShown({ term: debounced, data });
        setFailed(null);
        bump();
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted) return;
        setFailed({ term: debounced, message: errorMessage(err) });
      });
    return () => controller.abort();
  }, [debounced, enabled, identity]);

  // The typed term straight from the cache, when it is there: backspacing to a
  // term already searched answers on the keystroke, not after the debounce.
  const hit = searchable ? cache.get(cacheKey(identity, trimmed)) : undefined;
  const error = failed && failed.term === trimmed ? failed.message : null;

  return {
    data: searchable ? (hit ?? shown?.data ?? null) : null,
    dataTerm: hit ? trimmed : (shown?.term ?? ""),
    loading: searchable && !hit && !error,
    error,
  };
}

/** For tests. */
export function clearPaletteSearchCache(): void {
  cache.clear();
}
