"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { fetchJson, errorMessage, isAbortError } from "@/lib/api-client";
import {
  MIN_SEARCH,
  NARROWED_LIMIT,
  PALETTE_LIMIT,
  TermCache,
  type PaletteResults,
  type PaletteScope,
} from "@/lib/search/palette";

/**
 * Idle time after the last keystroke before a search fires. Short, because a
 * term typed past is aborted, which makes an early fire cheap.
 */
export const DEBOUNCE_MS = 150;

/**
 * Answers by term, for backspacing within one opening of the palette. Cleared
 * each time it opens: a cache that outlived the palette answered "search, not
 * found, create it, search again" with the stale "no matches".
 */
const cache = new TermCache<PaletteResults>();

/** The cache key: a term's answer differs per caller (folder ACLs), so it is per user,
 * and per scope, since a narrowed answer is one kind at a bigger limit. */
const cacheKey = (identity: string, scope: PaletteScope, term: string) =>
  `${identity}\u0000${scope}\u0000${term.toLowerCase()}`;

/** Rows asked for per kind: one more than the palette shows, so a group knows
 * whether there is more of it to offer. */
export const requestLimit = (scope: PaletteScope) =>
  (scope === "all" ? PALETTE_LIMIT : NARROWED_LIMIT) + 1;

export function paletteSearchUrl(term: string, scope: PaletteScope = "all"): string {
  return `/api/search?${new URLSearchParams({ q: term, type: scope, limit: String(requestLimit(scope)) })}`;
}

/**
 * Whether an answer for `shownTerm` in `shownScope` may stand in while the
 * typed term loads. Only when it is the same search, refined: the term grew or
 * shrank from it, or only the kind changed. An unrelated term's rows read as
 * results for what was typed.
 */
export function mayStandIn(
  shownTerm: string,
  shownScope: PaletteScope,
  term: string,
  scope: PaletteScope
): boolean {
  const a = shownTerm.toLowerCase();
  const b = term.toLowerCase();
  if (shownScope !== scope) return a === b;
  return b.startsWith(a) || a.startsWith(b);
}

interface PaletteSearch {
  /** The rows on screen: the typed term's answer, or a related one while it loads. */
  data: PaletteResults | null;
  /** The term `data` answers, for ranking rows against what they matched. */
  dataTerm: string;
  /** The scope `data` answers. */
  dataScope: PaletteScope;
  /** The typed term has not been answered yet (debounce or request in flight). */
  loading: boolean;
  /** The server's message for the typed term, when its search failed. */
  error: string | null;
  /** Ask again for the typed term, after a failure. */
  retry: () => void;
}

/**
 * The palette's server search. While a term loads, the answer to the term it
 * refines stays up and narrows in place, so typing reads as narrowing rather
 * than as a flicker between results and a spinner. A superseded request is
 * aborted, so a slow answer for "bra" can never land on top of "bracket".
 */
export function usePaletteSearch(
  term: string,
  identity: string,
  enabled: boolean,
  scope: PaletteScope = "all"
): PaletteSearch {
  const trimmed = term.trim();
  const searchable = trimmed.length >= MIN_SEARCH;
  // Each debounce fire is a new request, even for the same term: typing back
  // to a term that failed must ask again, and a value that did not change
  // would not re-run the fetch.
  const [debounced, setDebounced] = useState({ term: trimmed, n: 0 });
  const [attempt, retryNow] = useReducer((n: number) => n + 1, 0);
  const [shown, setShown] = useState<{
    term: string;
    scope: PaletteScope;
    data: PaletteResults;
  } | null>(null);
  const [failed, setFailed] = useState<{
    term: string;
    scope: PaletteScope;
    n: number;
    attempt: number;
    message: string;
  } | null>(null);
  // Re-renders after a fetch lands in the cache, which is outside React.
  const [, bump] = useReducer((n: number) => n + 1, 0);

  // A new opening starts clean: no answers from the last one.
  const wasEnabled = useRef(enabled);
  useEffect(() => {
    if (enabled && !wasEnabled.current) {
      cache.clear();
      queueMicrotask(() => setShown(null));
    }
    wasEnabled.current = enabled;
  }, [enabled]);

  useEffect(() => {
    const id = setTimeout(
      () =>
        // The first fire for the term the hook mounted with is that same
        // request; repeating it would fetch twice.
        setDebounced((d) => (d.n === 0 && d.term === trimmed ? d : { term: trimmed, n: d.n + 1 })),
      DEBOUNCE_MS
    );
    return () => clearTimeout(id);
  }, [trimmed]);

  useEffect(() => {
    const q = debounced.term;
    if (!enabled || q.length < MIN_SEARCH) return;
    const key = cacheKey(identity, scope, q);
    const cached = cache.get(key);
    if (cached) {
      // Promise-deferred so the effect does not set state synchronously.
      void Promise.resolve().then(() => setShown({ term: q, scope, data: cached }));
      return;
    }
    const controller = new AbortController();
    fetchJson<PaletteResults>(paletteSearchUrl(q, scope), { signal: controller.signal })
      .then((data) => {
        cache.set(key, data);
        setShown({ term: q, scope, data });
        setFailed(null);
        bump();
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted) return;
        setFailed({ term: q, scope, n: debounced.n, attempt, message: errorMessage(err) });
      });
    return () => controller.abort();
  }, [debounced, enabled, identity, scope, attempt]);

  const retry = useCallback(() => retryNow(), []);

  // The typed term straight from the cache, when it is there: backspacing to a
  // term already searched answers on the keystroke, not after the debounce.
  const hit = searchable ? cache.get(cacheKey(identity, scope, trimmed)) : undefined;
  const error =
    failed &&
    failed.term === trimmed &&
    failed.scope === scope &&
    failed.n === debounced.n &&
    failed.attempt === attempt
      ? failed.message
      : null;
  const standIn = shown && mayStandIn(shown.term, shown.scope, trimmed, scope) ? shown : null;

  return {
    data: searchable ? (hit ?? standIn?.data ?? null) : null,
    dataTerm: hit ? trimmed : (standIn?.term ?? ""),
    dataScope: hit ? scope : (standIn?.scope ?? scope),
    loading: searchable && !hit && !error,
    error,
    retry,
  };
}

/** For tests. */
export function clearPaletteSearchCache(): void {
  cache.clear();
}
