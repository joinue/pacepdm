"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Loader2 } from "@/components/icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormattedDate } from "@/components/ui/formatted-date";
import { Skeleton } from "@/components/ui/skeleton";
import { useFetch } from "@/hooks/use-fetch";
import { errorMessage, fetchJson } from "@/lib/api-client";
import type { HistoryEvent, HistoryPage } from "@/lib/record-history";

/**
 * A record's own history: what happened to this file, part, ECO or BOM,
 * newest first, one line an event, with a link to the ECO or release involved.
 *
 * It reads `GET /api/{files|parts|ecos|boms}/[id]/history`, which is gated by
 * the right to see the record. Before this, the only place any of it showed
 * was the tenant-wide audit log, which most people cannot open.
 *
 * Give it a `key` that changes when the record does (its version, its state)
 * and it reads again; it holds no subscription of its own.
 */
/**
 * Where `label` stands in `text` as a whole word, or -1. "Release" is not in
 * "Released 1 part": matching inside a word linked half of it.
 */
function wholeWordIndex(text: string, label: string): number {
  const isWordChar = (ch: string | undefined) => !!ch && /[A-Za-z0-9]/.test(ch);
  let from = 0;
  for (;;) {
    const at = text.indexOf(label, from);
    if (at === -1) return -1;
    if (!isWordChar(text[at - 1]) && !isWordChar(text[at + label.length])) return at;
    from = at + 1;
  }
}

/**
 * The sentence, with the record it mentions made into the link. "Released as
 * Rev B by ECO-0011." links "ECO-0011" where it stands; a link the sentence
 * does not name (a release) follows it.
 */
function EventText({ event }: { event: HistoryEvent }) {
  const { text, link } = event;
  if (!link) return <>{text}</>;
  const anchor = (
    <Link
      href={link.href}
      className="inline-flex items-center gap-0.5 whitespace-nowrap text-primary hover:underline"
    >
      {link.label}
      <ArrowUpRight className="size-3" aria-hidden="true" />
    </Link>
  );
  const at = wholeWordIndex(text, link.label);
  if (at === -1) {
    return (
      <>
        {text} {anchor}
      </>
    );
  }
  return (
    <>
      {text.slice(0, at)}
      {anchor}
      {text.slice(at + link.label.length)}
    </>
  );
}

export function RecordHistory({
  url,
  emptyText = "Nothing has been recorded yet.",
}: {
  /** The record's history endpoint, without a query string. */
  url: string;
  emptyText?: string;
}) {
  const { data, loading, error } = useFetch<HistoryPage>(url);
  // Pages after the first, appended as "Show earlier" is pressed.
  const [older, setOlder] = useState<HistoryEvent[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  // The first page decides where "earlier" starts. Set through a microtask so
  // the effect body itself sets no state (react-hooks/set-state-in-effect).
  useEffect(() => {
    if (!data) return;
    queueMicrotask(() => {
      setOlder([]);
      setNextBefore(data.nextBefore);
    });
  }, [data]);

  async function showEarlier() {
    if (!nextBefore) return;
    setLoadingOlder(true);
    try {
      const page = await fetchJson<HistoryPage>(`${url}?before=${encodeURIComponent(nextBefore)}`);
      setOlder((prev) => [...prev, ...page.events]);
      setNextBefore(page.nextBefore);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoadingOlder(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="space-y-3" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="space-y-1.5">
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
        ))}
      </div>
    );
  }
  if (error) return <p className="text-sm text-destructive">{errorMessage(error)}</p>;

  const events = [...(data?.events ?? []), ...older];
  if (events.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  }

  return (
    <div className="space-y-3">
      <ol className="space-y-3">
        {events.map((event) => (
          <li key={event.id} className="text-sm">
            <p>
              <EventText event={event} />
            </p>
            {event.detail && (
              <p className="text-muted-foreground italic">&ldquo;{event.detail}&rdquo;</p>
            )}
            <p className="text-xs text-muted-foreground">
              {event.actor ?? "System"} &middot; <FormattedDate date={event.at} />
            </p>
          </li>
        ))}
      </ol>
      {nextBefore && (
        <Button variant="outline" size="sm" onClick={showEarlier} disabled={loadingOlder}>
          {loadingOlder && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
          Show earlier
        </Button>
      )}
    </div>
  );
}
