"use client";

import { StatusBadge } from "@/components/ui/status-badge";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { useEffect, useId, useRef, useState } from "react";
import { Loader2, PartsIcon, Search } from "@/components/icons";
import { Input } from "@/components/ui/input";
import { fetchJson, errorMessage, isAbortError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { PartSearchResult } from "../types";

/** How many matches the picker lists. Searching narrows; it does not scroll. */
const RESULTS_SHOWN = 8;

/**
 * Search the parts library and pick one. The one picker every BOM screen
 * uses: Add item, "Link to part" on a line, and the part a new BOM builds.
 *
 * Searching aborts the request before it, so a slow early answer can never
 * overwrite a later one, and a failed search says so instead of reading as
 * "no parts match". Arrow keys move through the results and Enter picks.
 */
export function PartPicker({
  onSelect,
  excludeIds,
  autoFocus,
  placeholder = "Search parts by number or name",
  className,
}: {
  onSelect: (part: PartSearchResult) => void;
  /** Parts that cannot be picked here, e.g. the part the BOM itself builds. */
  excludeIds?: ReadonlySet<string>;
  autoFocus?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PartSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const listId = useId();
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const q = query.trim();
    abortRef.current?.abort();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      setError(null);
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        // `GET /api/parts` answers `{ parts, total }`. Asks for one more than
        // it shows, so a part excluded here still leaves eight to show.
        const data = await fetchJson<{ parts: PartSearchResult[] }>(
          `/api/parts?q=${encodeURIComponent(q)}&limit=${RESULTS_SHOWN + 1}`,
          { signal: controller.signal }
        );
        const list = (data.parts ?? []).filter((p) => !excludeIds?.has(p.id));
        setResults(list.slice(0, RESULTS_SHOWN));
        setActive(0);
        setError(null);
      } catch (err) {
        if (isAbortError(err)) return;
        setResults([]);
        setError(errorMessage(err));
      } finally {
        if (abortRef.current === controller) setSearching(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, excludeIds]);

  function pick(part: PartSearchResult) {
    onSelect(part);
    setQuery("");
    setResults([]);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      // Picks rather than submitting the form the picker sits in.
      e.preventDefault();
      pick(results[active]);
    }
  }

  const showEmpty = !searching && !error && query.trim().length >= 2 && results.length === 0;

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="h-8 pl-8 text-sm"
          autoFocus={autoFocus}
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
        />
        {searching && (
          <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
        )}
      </div>

      {error && <p className="px-1 text-xs text-destructive">{error}</p>}
      {showEmpty && (
        <p className="px-1 text-xs text-muted-foreground">
          No parts match &ldquo;{query.trim()}&rdquo;.
        </p>
      )}

      {results.length > 0 && (
        <div id={listId} role="listbox" className="max-h-52 overflow-y-auto rounded-lg bg-fill p-1">
          {results.map((p, i) => {
            const cost = p.unitCost ?? p.estimatedCost ?? null;
            return (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(p)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors duration-160 ease-ios",
                  i === active ? "bg-background shadow-soft" : "hover:bg-background/60"
                )}
              >
                {p.thumbnailUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={p.thumbnailUrl}
                    alt=""
                    className="h-7 w-7 shrink-0 rounded object-cover"
                  />
                ) : (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-background">
                    <PartsIcon className="h-3.5 w-3.5 text-muted-foreground" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <MiddleTruncate text={p.partNumber} className="font-mono text-xs" />
                    {/* Which revision, and is it released: the two things to
                        know before putting a part on a BOM. */}
                    {p.revision && (
                      <span className="shrink-0 font-mono text-3xs text-muted-foreground">
                        Rev {p.revision}
                      </span>
                    )}
                    {p.lifecycleState && (
                      <StatusBadge
                        status={p.lifecycleState}
                        kind="lifecycle"
                        className="shrink-0 px-1 py-0 text-4xs"
                      />
                    )}
                  </span>
                  <span title={p.name} className="block truncate text-xs text-muted-foreground">
                    {p.name}
                  </span>
                </span>
                {cost !== null && (
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    ${cost.toFixed(2)}
                    {p.unitCost === null && " est."}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
