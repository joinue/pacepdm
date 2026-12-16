"use client";

import { useEffect, useState } from "react";
import { Link2, Loader2, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useFetch } from "@/hooks/use-fetch";
import { errorMessage } from "@/lib/api-client";
import { RECORD_KIND_LABELS, type PickedRecord, type RecordKind } from "@/lib/record-refs";
import { cn } from "@/lib/utils";
import { RECORD_ICONS } from "./record-chips";

/** Fewest letters sent to the search route. One letter matches nearly every row. */
const MIN_SEARCH = 2;
const ROWS = 8;

interface Found {
  id: string;
  label: string;
}

/** Where a kind is searched, or null when there is not enough to search for. */
function searchUrl(kind: RecordKind, term: string): string | null {
  const q = encodeURIComponent(term);
  // Releases are listed newest first, so the latest ones are offered before
  // anything is typed. The rest are found by the app's own search.
  if (kind === "release") return `/api/releases?limit=${ROWS}${term ? `&q=${q}` : ""}`;
  if (term.length < MIN_SEARCH) return null;
  const type = kind === "part" ? "parts" : kind === "file" ? "files" : "ecos";
  return `/api/search?q=${q}&type=${type}&limit=${ROWS}`;
}

/** The search answers, as rows. Each route has its own shape. */
function found(kind: RecordKind, data: unknown): Found[] {
  if (!data) return [];
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  if (kind === "release") {
    return (Array.isArray(data) ? data : []).map((row: Record<string, unknown>) => ({
      id: text(row.id),
      label: text(row.name) || text(row.ecoNumber),
    }));
  }
  const bucket = (data as Record<string, unknown>)[
    kind === "part" ? "parts" : kind === "file" ? "files" : "ecos"
  ];
  return (Array.isArray(bucket) ? bucket : []).map((row: Record<string, unknown>) => ({
    id: text(row.id),
    label:
      kind === "part"
        ? [text(row.partNumber), text(row.name)].filter(Boolean).join(" ")
        : kind === "eco"
          ? [text(row.ecoNumber), text(row.title)].filter(Boolean).join(": ")
          : text(row.name),
  }));
}

const PLACEHOLDER: Record<RecordKind, string> = {
  part: "Find a part by number or name",
  file: "Find a file by name",
  eco: "Find an ECO by number or title",
  release: "Find a release",
};

/**
 * Say which record something is about: a part, a file, an ECO or a release,
 * one of each at most.
 *
 * Updates and Issues both use it, so "the bracket on P-100" is the same
 * choice made the same way in both. It searches with the app's own search,
 * which already shows a person only the files in folders they can open. The
 * routes check every id again when it is saved.
 *
 * What is picked shows as chips beside the button, each with its own way out.
 */
export function RecordPicker({
  kinds,
  value,
  onChange,
  label = "Link a record",
  disabled = false,
}: {
  /** The kinds on offer, in tab order. */
  kinds: readonly RecordKind[];
  value: readonly PickedRecord[];
  onChange: (next: PickedRecord[]) => void;
  /** The button's words while nothing is picked. */
  label?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<RecordKind>(kinds[0]);
  const [term, setTerm] = useState("");
  // What is searched for trails what is typed, so a word is one request.
  const [searched, setSearched] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearched(term.trim()), 250);
    return () => clearTimeout(timer);
  }, [term]);

  const url = open ? searchUrl(kind, searched) : null;
  const { data, loading, error } = useFetch<unknown>(url);
  const rows = url ? found(kind, data) : [];
  const noun = RECORD_KIND_LABELS[kind].toLowerCase();

  function pick(row: Found) {
    onChange([...value.filter((record) => record.kind !== kind), { kind, ...row }]);
    setOpen(false);
    setTerm("");
    setSearched("");
  }

  function showKind(next: RecordKind) {
    setKind(next);
    setTerm("");
    setSearched("");
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {value.map((record) => {
        const Icon = RECORD_ICONS[record.kind];
        return (
          <span
            key={record.kind}
            className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-md bg-fill py-0.5 pr-1 pl-2 text-xs sm:max-w-60"
          >
            <Icon className="size-3 shrink-0 text-muted-foreground" />
            <span className="truncate">{record.label}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${record.label}`}
              disabled={disabled}
              onClick={() => onChange(value.filter((r) => r.kind !== record.kind))}
            >
              <X />
            </Button>
          </span>
        );
      })}

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button type="button" variant="ghost" size="sm" disabled={disabled}>
              <Link2 />
              {value.length > 0 ? "Change" : label}
            </Button>
          }
        />
        <PopoverContent align="start" aria-label={label} className="w-80 gap-2">
          {kinds.length > 1 && (
            <Tabs
              value={kind}
              onValueChange={(next) => {
                const chosen = kinds.find((k) => k === next);
                if (chosen) showKind(chosen);
              }}
            >
              <TabsList className="w-full">
                {kinds.map((k) => (
                  <TabsTrigger key={k} value={k}>
                    {RECORD_KIND_LABELS[k]}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          )}
          <Input
            autoFocus
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder={PLACEHOLDER[kind]}
            aria-label={PLACEHOLDER[kind]}
          />
          <div className="max-h-56 min-h-16 overflow-y-auto">
            {!url ? (
              <p className="p-2 text-xs text-muted-foreground">
                Type at least {MIN_SEARCH} letters to find a {noun}.
              </p>
            ) : loading ? (
              <p className="flex items-center gap-2 p-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                Searching
              </p>
            ) : error ? (
              <p className="p-2 text-xs text-destructive">{errorMessage(error)}</p>
            ) : rows.length === 0 ? (
              <p className="p-2 text-xs text-muted-foreground">
                {searched ? `No ${noun} matches that.` : `There is no ${noun} yet.`}
              </p>
            ) : (
              <ul
                role="listbox"
                aria-label={`${RECORD_KIND_LABELS[kind]}s`}
                className="space-y-0.5"
              >
                {rows.map((row) => {
                  const picked = value.some((r) => r.kind === kind && r.id === row.id);
                  return (
                    <li key={row.id} role="option" aria-selected={picked}>
                      <button
                        type="button"
                        onClick={() => pick(row)}
                        className={cn(
                          "w-full cursor-pointer truncate rounded-md px-2 py-1.5 text-left text-sm transition-colors outline-none hover:bg-fill-hover focus-visible:ring-4 focus-visible:ring-focus-ring",
                          picked && "bg-primary-tint"
                        )}
                      >
                        {row.label}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
