"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronRight, Search } from "@/components/icons";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { useHelpIndex } from "@/hooks/use-help-index";
import { errorMessage } from "@/lib/api-client";
import { searchHelp, type HelpSearchResult } from "@/lib/help/search/search";
import { HELP_SEARCH_MAX, HELP_SEARCH_MIN, HELP_SIGNALS_URL } from "@/lib/help/signals";
import { cn } from "@/lib/utils";
import { HELP_CONTACT_HREF } from "./help-contact";

// The help center's search field. The index (every article's title, summary,
// keywords and prose by section) is one static file, fetched the first time
// the field takes focus: most visits open a topic and never search.

const NO_RESULT: HelpSearchResult = { hits: [], corrected: null };

export function HelpSearch({
  variant = "hero",
  className,
}: {
  /** "hero": the hub's wide field, results pushed below. "bar": the compact
   * field in the help header, results floating over the page. */
  variant?: "hero" | "bar";
  className?: string;
}) {
  const [query, setQuery] = React.useState("");
  const [reached, setReached] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const index = useHelpIndex(reached);
  const result = React.useMemo(
    () => (index.data ? searchHelp(index.data, query) : NO_RESULT),
    [index.data, query]
  );
  const active = open && query.trim().length > 0;
  useReportEmptySearch(query, index.data ? result.hits.length : null);

  // A click outside the field and its results closes them.
  React.useEffect(() => {
    if (!active) return;
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [active]);

  return (
    <div
      ref={rootRef}
      className={cn("relative w-full", className)}
      onFocusCapture={() => {
        setReached(true);
        setOpen(true);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <InputGroup>
        <InputGroupAddon>
          <Search className="size-4" />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          placeholder={variant === "hero" ? "Search the help center" : "Search help"}
          aria-label="Search help articles"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
        />
      </InputGroup>
      {active ? (
        <div
          className={cn(
            "overflow-hidden rounded-xl border border-border bg-card text-left shadow-lg",
            variant === "hero"
              ? "mt-3"
              : "absolute top-full right-0 z-50 mt-2 max-h-96 w-screen max-w-md overflow-y-auto"
          )}
        >
          <HelpSearchResults
            query={query}
            result={result}
            loading={!index.data && !index.error}
            error={index.error}
            retry={index.refetch}
            onPick={() => setOpen(false)}
          />
        </div>
      ) : null}
    </div>
  );
}

/** How long a search has to sit unchanged before it counts as asked. */
const EMPTY_SEARCH_SETTLE_MS = 2000;

/**
 * Tell us about a search that found nothing, once it has settled: what people
 * look for that is not written yet. Sent once per distinct search while the
 * page is open, as a beacon, so it never holds up the page or shows an error
 * to someone who did not ask to send anything. It carries the words only
 * (migration 087).
 */
function useReportEmptySearch(query: string, hitCount: number | null) {
  const sent = React.useRef(new Set<string>());
  const text = query.trim().toLowerCase().slice(0, HELP_SEARCH_MAX);
  React.useEffect(() => {
    if (hitCount !== 0 || text.length < HELP_SEARCH_MIN || sent.current.has(text)) return;
    const timer = window.setTimeout(() => {
      sent.current.add(text);
      const body = new Blob([JSON.stringify({ kind: "no_results", searchText: text })], {
        type: "application/json",
      });
      navigator.sendBeacon?.(HELP_SIGNALS_URL, body);
    }, EMPTY_SEARCH_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [text, hitCount]);
}

function HelpSearchResults({
  query,
  result,
  loading,
  error,
  retry,
  onPick,
}: {
  query: string;
  result: HelpSearchResult;
  loading: boolean;
  error: Error | null;
  retry: () => void;
  onPick: () => void;
}) {
  if (error) {
    return (
      <div className="px-4 py-5 text-sm text-muted-foreground">
        <p>Search did not load: {errorMessage(error)}</p>
        <button
          type="button"
          onClick={retry}
          className="mt-2 font-medium text-primary underline-offset-2 hover:underline"
        >
          Try again
        </button>
      </div>
    );
  }
  if (loading) {
    return (
      <p className="px-4 py-5 text-sm text-muted-foreground" role="status">
        Searching…
      </p>
    );
  }
  if (result.hits.length === 0) {
    return (
      <div className="px-4 py-5 text-sm text-muted-foreground">
        <p>
          No articles match &ldquo;{query.trim()}&rdquo;. Try another word, or browse the topics.
        </p>
        <a
          href={HELP_CONTACT_HREF}
          className="mt-2 inline-block font-medium text-primary underline-offset-2 hover:underline"
        >
          Ask us instead
        </a>
      </div>
    );
  }
  return (
    <>
      {result.corrected ? (
        <p className="border-b border-border px-4 py-2 text-xs text-muted-foreground">
          Showing results for &ldquo;{result.corrected}&rdquo;
        </p>
      ) : null}
      <ul>
        {result.hits.map((hit) => (
          <li key={hit.href} className="border-b border-border last:border-b-0">
            <Link
              href={hit.href}
              onClick={onPick}
              className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-foreground">{hit.doc.title}</span>
                {/* The line that matched when there is one, so the row says why it came back. */}
                <span className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                  {hit.snippet?.text ?? hit.doc.summary}
                </span>
                <span className="mt-1 block text-2xs text-muted-foreground">
                  {hit.doc.category}
                  {hit.snippet?.heading ? ` · ${hit.snippet.heading}` : ""}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
